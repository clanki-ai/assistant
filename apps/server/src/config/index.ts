import { isIP } from "node:net";
import { join, resolve } from "node:path";

import { withDefault } from "@clanki/contracts/schema";
import { getClankiHome, LOCAL_SECRET_FILE } from "@clanki/home";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";
import * as SchemaIssue from "effect/SchemaIssue";

import { loadOrCreateSecret, loadSecret, replaceSecret } from "./secret.ts";

/** Whether a host name, as `URL` writes it, is `localhost` or ends with it. */
function isLocalhost(hostname: string): boolean {
  return /^(.+\.)?localhost\.?$/.test(hostname);
}

/**
 * Not `http://localhost`: browsers try `[::1]` first for that name, where another program can listen
 * and would then get the links and cookies meant for this server. With HTTPS, such as that of
 * portless, the other program has no certificate for the name.
 */
const httpUrl = Schema.String.check(
  Schema.makeFilter((url) => {
    const parsed = /^https?:\/\//i.test(url) ? URL.parse(url) : null;
    if (!parsed) {
      return "Not a web address";
    }
    return (
      parsed.protocol !== "http:" ||
      !isLocalhost(parsed.hostname) ||
      "Write 127.0.0.1 instead of localhost, which can lead to another program"
    );
  }),
);

/** The address in the one spelling that `URL` gives it, so that `0` is `0.0.0.0` and `::0` is `::`. */
const listenHost = Schema.String.pipe(
  Schema.decodeTo(Schema.String, {
    decode: SchemaGetter.transformEffect((value, options) => {
      const url = URL.parse(`http://${value.includes(":") ? `[${value}]` : value}`);
      if (!url || url.host === "" || url.href !== `http://${url.host}/`) {
        const message = "Not an address to listen on";
        return Effect.fail(new SchemaIssue.InvalidValue({ message }, value, options));
      }
      return Effect.succeed(
        isLocalhost(url.hostname) ? "127.0.0.1" : url.hostname.replaceAll(/[[\]]/g, ""),
      );
    }),
    encode: SchemaGetter.forbiddenEncoding,
  }),
);

export function isEveryAddress(host: string): boolean {
  return ["0.0.0.0", "::", "::ffff:0:0"].includes(host);
}

function getLocalOrigin(host: string, port: number): string {
  const name = host.includes(":") ? `[${host}]` : host;
  return new URL(`http://${isEveryAddress(host) ? "127.0.0.1" : name}:${port}`).origin;
}

const splitList = (value: string) => value.split(",").flatMap((entry) => entry.trim() || []);

const urlList = Schema.String.pipe(
  Schema.decodeTo(Schema.Array(httpUrl), {
    decode: SchemaGetter.transform(splitList),
    encode: SchemaGetter.forbiddenEncoding,
  }),
);

const ipAddress = Schema.String.check(
  Schema.makeFilter((address) => isIP(address) !== 0 || "Not an IP address"),
);
const proxies = Schema.String.pipe(
  Schema.decodeTo(
    Schema.Union([Schema.Literal("loopback"), Schema.mutable(Schema.Array(ipAddress))]),
    {
      decode: SchemaGetter.transform((value) => (value === "loopback" ? value : splitList(value))),
      encode: SchemaGetter.forbiddenEncoding,
    },
  ),
);

const optionalText = Schema.optionalKey(Schema.String);
const envSchema = Schema.Struct({
  HOST: withDefault(listenHost, "127.0.0.1"),
  PORT: withDefault(
    Schema.FiniteFromString.check(
      Schema.isInt(),
      Schema.isBetween({ minimum: 1, maximum: 65_535 }),
    ),
    "3000",
  ),
  DATA_DIR: optionalText,
  LOG_FILE: optionalText,
  TRUSTED_ORIGINS: withDefault(urlList, ""),
  TRUST_PROXY: withDefault(proxies, ""),
  PUBLIC_URL: Schema.optionalKey(httpUrl),
  // Set by portless, which serves the development server under this address.
  PORTLESS_URL: Schema.optionalKey(httpUrl),
  /** `1` from the desktop app, which then answers messages of this process. */
  DESKTOP_APP: optionalText,
  SENTRY_DSN: optionalText,
  SENTRY_RELEASE: optionalText,
  // Set by `bin/start.ts` and `bin/dev.ts`.
  NODE_ENV: optionalText,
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
  };
  /** Where the sign-ins with AI providers are. */
  clankiHome: string;
  sentry: {
    dsn: string | undefined;
    release: string | undefined;
    environment: "production" | "development";
  };
  /** Whether the desktop app started this server. */
  isDesktopApp: boolean;
};

/** @internal Exported for its tests. */
export function parseConfig(env: Record<string, string | undefined>): AppConfig {
  // Unset and blank variables mean the same thing, so `FOO=` in `.env` is harmless.
  const given = Object.entries(env).flatMap(([name, value]) => {
    const text = value?.trim();
    return text ? [[name, text]] : [];
  });
  const parsed = Schema.decodeUnknownResult(envSchema)(Object.fromEntries(given), {
    errors: "all",
  });
  if (Result.isFailure(parsed)) {
    const { issues } = SchemaIssue.makeFormatterStandardSchemaV1()(parsed.failure.issue);
    const details = issues
      .map(({ path = [], message }) => `${path.map(String).join(".")}: ${message}`)
      .join("; ");
    throw new Error(`Invalid configuration. ${details}`);
  }

  const values = parsed.success;
  const clankiHome = getClankiHome(env);
  const dataDir = values.DATA_DIR ? resolve(values.DATA_DIR) : join(clankiHome, "data");
  const localOrigin = getLocalOrigin(values.HOST, values.PORT);
  const baseUrl = values.PUBLIC_URL ?? values.PORTLESS_URL ?? localOrigin;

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
    },
    clankiHome,
    sentry: {
      dsn: values.SENTRY_DSN,
      release: values.SENTRY_RELEASE,
      environment: values.NODE_ENV === "production" ? "production" : "development",
    },
    isDesktopApp: values.DESKTOP_APP === "1" && process.send !== undefined,
  };
}

let cached: AppConfig | undefined;

/** Reads `process.env` once. Entry points load `.env` before anything calls this. */
export function getConfig(): AppConfig {
  cached ??= parseConfig(process.env);
  return cached;
}

/** Opens a session for whoever can read the data folder. The desktop app uses it. */
export function getLocalSecret(config: AppConfig = getConfig()): string {
  return loadOrCreateSecret(resolve(config.dataDir, LOCAL_SECRET_FILE));
}

/** Makes the secret worthless to whoever has it. The desktop app reads the new one when it needs it. */
export function replaceLocalSecret(config: AppConfig = getConfig()): void {
  replaceSecret(resolve(config.dataDir, LOCAL_SECRET_FILE));
}

const CREDENTIAL_KEY_FILE = "credential-key";
const CREDENTIAL_KEY_ADVICE =
  "Restore it from a backup, or delete it. Then you only have to enter the app password of Gmail again; your mail and other data stay.";

/** Encrypts the credentials in the database. */
export function getCredentialSecret(config: AppConfig): string {
  return loadOrCreateSecret(resolve(config.dataDir, CREDENTIAL_KEY_FILE), CREDENTIAL_KEY_ADVICE);
}

/** The same, but null when it does not exist. The credentials that need it are then lost. */
export function findCredentialSecret(config: AppConfig): string | null {
  return loadSecret(resolve(config.dataDir, CREDENTIAL_KEY_FILE), CREDENTIAL_KEY_ADVICE);
}
