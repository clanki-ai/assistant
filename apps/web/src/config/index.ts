import { join, resolve } from "node:path";

import { getClankiHome, LOCAL_SECRET_FILE } from "@clanki/home";
import { z } from "zod";

import { loadOrCreateSecret, replaceSecret } from "./secret.ts";

/** Unset and blank variables mean the same thing, so `FOO=` in `.env` is harmless. */
const optionalText = z
  .string()
  .trim()
  .transform((value) => (value === "" ? undefined : value))
  .optional();

/** Whether a host name, as `URL` writes it, is `localhost` or ends with it. */
function isLocalhost(hostname: string): boolean {
  return /^(.+\.)?localhost\.?$/.test(hostname);
}

/**
 * Not `http://localhost`: browsers try `[::1]` first for that name, where another program can listen
 * and would then get the links and cookies meant for this server. With HTTPS, such as that of
 * portless, the other program has no certificate for the name.
 */
const httpUrl = z.url({ protocol: /^https?$/ }).refine(
  (url) => {
    const parsed = URL.parse(url);
    return parsed?.protocol !== "http:" || !isLocalhost(parsed.hostname);
  },
  { error: "Write 127.0.0.1 instead of localhost, which can lead to another program" },
);

/** The address in the one spelling that `URL` gives it, so that `0` is `0.0.0.0` and `::0` is `::`. */
const listenHost = z.string().transform((value, context) => {
  const url = URL.parse(`http://${value.includes(":") ? `[${value}]` : value}`);
  if (!url || url.host === "" || url.href !== `http://${url.host}/`) {
    context.addIssue({ code: "custom", message: "Not an address to listen on" });
    return z.NEVER;
  }
  return isLocalhost(url.hostname) ? "127.0.0.1" : url.hostname.replaceAll(/[[\]]/g, "");
});

/** Whether a server on `host` listens on every address of this machine. */
export function isEveryAddress(host: string): boolean {
  return ["0.0.0.0", "::", "::ffff:0:0"].includes(host);
}

/** The address of a server that listens on `host`. */
function getLocalOrigin(host: string, port: number): string {
  const name = host.includes(":") ? `[${host}]` : host;
  return new URL(`http://${isEveryAddress(host) ? "127.0.0.1" : name}:${port}`).origin;
}

function splitList(value: string | undefined): string[] {
  return (value ?? "").split(",").flatMap((entry) => entry.trim() || []);
}

const envSchema = z.object({
  HOST: optionalText.transform((value) => value ?? "127.0.0.1").pipe(listenHost),
  PORT: optionalText
    .transform((value) => (value === undefined ? 3000 : Number(value)))
    .pipe(z.number().int().min(1).max(65_535)),
  DATA_DIR: optionalText,
  LOG_FILE: optionalText,
  TRUSTED_ORIGINS: optionalText.transform(splitList).pipe(z.array(httpUrl)),
  TRUST_PROXY: optionalText
    .transform((value) => (value === "loopback" ? value : splitList(value)))
    .pipe(z.union([z.literal("loopback"), z.array(z.union([z.ipv4(), z.ipv6()]))])),
  BETTER_AUTH_URL: optionalText.pipe(httpUrl.optional()),
  // Set by portless, which serves the development server under this address.
  PORTLESS_URL: optionalText.pipe(httpUrl.optional()),
  BETTER_AUTH_SECRET: optionalText,
  GOOGLE_CLIENT_ID: optionalText,
  GOOGLE_CLIENT_SECRET: optionalText,
  GMAIL_PUBSUB_TOPIC: optionalText,
  GMAIL_PUSH_VERIFICATION_TOKEN: optionalText,
  SENTRY_DSN: optionalText,
  SENTRY_RELEASE: optionalText,
});

export type AppConfig = {
  host: string;
  port: number;
  /** Proxies whose `X-Forwarded-*` headers are believed: those on this machine, or by address. */
  trustProxy: "loopback" | string[];
  dataDir: string;
  databaseFile: string;
  /** Where the output of this server goes, if whoever started it said so. Error pages name it. */
  logFile: string | undefined;
  auth: {
    baseUrl: string;
    /** Origins under which this server may be reached. Requests for or from others are refused. */
    trustedOrigins: string[];
    /** Taken from the environment; `resolveAuthSecret` falls back to a generated one. */
    secret: string | undefined;
  };
  /** Null unless both the client id and the secret are set. */
  google: { clientId: string; clientSecret: string } | null;
  gmailPush: { pubsubTopic: string | undefined; verificationToken: string | undefined };
  /** Where the sign-ins with AI providers are. */
  clankiHome: string;
  sentry: { dsn: string | undefined; release: string | undefined };
};

export function parseConfig(env: Record<string, string | undefined>): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid configuration. ${details}`);
  }

  const values = parsed.data;
  const clankiHome = getClankiHome(env);
  const dataDir = values.DATA_DIR ? resolve(values.DATA_DIR) : join(clankiHome, "data");
  const localOrigin = getLocalOrigin(values.HOST, values.PORT);
  const baseUrl = values.BETTER_AUTH_URL ?? values.PORTLESS_URL ?? localOrigin;

  return {
    host: values.HOST,
    port: values.PORT,
    trustProxy: values.TRUST_PROXY,
    dataDir,
    databaseFile: resolve(dataDir, "clanki.db"),
    logFile: values.LOG_FILE,
    auth: {
      baseUrl,
      trustedOrigins: [
        ...new Set([
          new URL(baseUrl).origin,
          ...(values.PORTLESS_URL ? [new URL(values.PORTLESS_URL).origin] : []),
          localOrigin,
          `http://127.0.0.1:${values.PORT}`,
          ...values.TRUSTED_ORIGINS.map((origin) => new URL(origin).origin),
        ]),
      ],
      secret: values.BETTER_AUTH_SECRET,
    },
    google:
      values.GOOGLE_CLIENT_ID && values.GOOGLE_CLIENT_SECRET
        ? { clientId: values.GOOGLE_CLIENT_ID, clientSecret: values.GOOGLE_CLIENT_SECRET }
        : null,
    gmailPush: {
      pubsubTopic: values.GMAIL_PUBSUB_TOPIC,
      verificationToken: values.GMAIL_PUSH_VERIFICATION_TOKEN,
    },
    clankiHome,
    sentry: { dsn: values.SENTRY_DSN, release: values.SENTRY_RELEASE },
  };
}

let cached: AppConfig | undefined;

/** Reads `process.env` once. Entry points load `.env` before anything calls this. */
export function getConfig(): AppConfig {
  cached ??= parseConfig(process.env);
  return cached;
}

export function resolveAuthSecret(config: AppConfig): string {
  return config.auth.secret ?? loadOrCreateSecret(resolve(config.dataDir, "auth-secret"));
}

/** Opens a session for whoever can read the data folder. The desktop app uses it. */
export function getLocalSecret(config: AppConfig = getConfig()): string {
  return loadOrCreateSecret(resolve(config.dataDir, LOCAL_SECRET_FILE));
}

/** Makes the secret worthless to whoever has it. The desktop app reads the new one when it needs it. */
export function replaceLocalSecret(config: AppConfig = getConfig()): void {
  replaceSecret(resolve(config.dataDir, LOCAL_SECRET_FILE));
}
