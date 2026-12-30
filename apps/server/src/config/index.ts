import { isIP } from "node:net";
import { join, resolve } from "node:path";

import { describeIssues } from "@clanki/contracts/parse";
import { withDefault } from "@clanki/contracts/schema";
import { getClankiHome, LOCAL_SECRET_FILE } from "@clanki/home";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaGetter from "effect/SchemaGetter";
import * as SchemaIssue from "effect/SchemaIssue";

import { loadOrCreateSecret, loadSecret, replaceSecret } from "./secret.ts";

function isLocalhost(hostname: string): boolean {
  return /^(.+\.)?localhost\.?$/.test(hostname);
}

/**
 * Not `http://localhost`: browsers try `[::1]` first for that name, where another program can listen
 * and get the links and cookies meant for this server. With HTTPS, it has no certificate.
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

/** Without encryption only on this computer, where a relay can run for a test. */
const originOf = (protocol: "wss" | "https", example: string) =>
  Schema.String.check(
    Schema.makeFilter((text) => {
      const url = URL.parse(text);
      const isLocal =
        url?.hostname === "127.0.0.1" && `${protocol}:` === url.protocol.replace(/:$/, "s:");
      return (
        ((url?.protocol === `${protocol}:` || isLocal) && url.href === `${url.origin}/`) ||
        `Enter an address such as ${example}`
      );
    }),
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
  LOG_FILE: optionalText,
  TRUSTED_ORIGINS: withDefault(urlList, ""),
  TRUST_PROXY: withDefault(proxies, ""),
  PUBLIC_URL: Schema.optionalKey(httpUrl),
  PORTLESS_URL: Schema.optionalKey(httpUrl),
  CONNECT_RELAY: withDefault(originOf("wss", "wss://connect.clanki.ai"), "wss://connect.clanki.ai"),
  CONNECT_ACCOUNT: withDefault(
    originOf("https", "https://account.clanki.ai"),
    "https://account.clanki.ai",
  ),
  CLAUDE_CONFIG_DIR: optionalText,
  DESKTOP_APP: optionalText,
  LAUNCHER: optionalText,
  SENTRY_DSN: optionalText,
  SENTRY_RELEASE: optionalText,
  NODE_ENV: optionalText,
});

export type AppConfig = {
  host: string;
  port: number;
  trustProxy: "loopback" | string[];
  dataDir: string;
  databaseFile: string;
  logFile: string | undefined;
  auth: {
    baseUrl: string;
    /** Where programs on this computer reach it. */
    localOrigin: string;
    trustedOrigins: string[];
  };
  /** The origin of the relay of Connect, such as `wss://connect.clanki.ai`. */
  connectRelay: string;
  /** The origin of the service that has the accounts of the relay. */
  connectAccount: string;
  clankiHome: string;
  /** Where Claude Code keeps its own files, unless it is the default. */
  claudeConfigDir: string | undefined;
  sentry: {
    dsn: string | undefined;
    release: string | undefined;
    environment: "production" | "development";
  };
  isDesktopApp: boolean;
  /** Whether the program that started this server can also replace it with a new version. */
  hasUpdates: boolean;
};

/** @internal Exported for its tests. */
export function parseConfig(env: Record<string, string | undefined>): AppConfig {
  // `FOO=` in `.env` means the same as leaving it out.
  const given = Object.entries(env).flatMap(([name, value]) => {
    const text = value?.trim();
    return text ? [[name, text]] : [];
  });
  const parsed = Schema.decodeUnknownResult(envSchema)(Object.fromEntries(given), {
    errors: "all",
  });
  if (Result.isFailure(parsed)) {
    throw new Error(`Invalid configuration. ${describeIssues(parsed.failure.issue)}`);
  }

  const values = parsed.success;
  const clankiHome = getClankiHome(env);
  const dataDir = join(clankiHome, "data");
  const localOrigin = getLocalOrigin(values.HOST, values.PORT);
  const isDesktopApp = values.DESKTOP_APP === "1" && process.send !== undefined;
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
      localOrigin,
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
    connectRelay: new URL(values.CONNECT_RELAY).origin,
    connectAccount: new URL(values.CONNECT_ACCOUNT).origin,
    clankiHome,
    claudeConfigDir: values.CLAUDE_CONFIG_DIR,
    sentry: {
      dsn: values.SENTRY_DSN,
      release: values.SENTRY_RELEASE,
      environment: values.NODE_ENV === "production" ? "production" : "development",
    },
    isDesktopApp,
    hasUpdates: isDesktopApp || (values.LAUNCHER === "1" && process.send !== undefined),
  };
}

let cached: AppConfig | undefined;

/** Entry points load `.env` before anything calls this. */
export function getConfig(): AppConfig {
  cached ??= parseConfig(process.env);
  return cached;
}

export function getLocalSecret(config: AppConfig = getConfig()): string {
  return loadOrCreateSecret(resolve(config.dataDir, LOCAL_SECRET_FILE));
}

export function replaceLocalSecret(config: AppConfig = getConfig()): void {
  replaceSecret(resolve(config.dataDir, LOCAL_SECRET_FILE));
}

const CONNECT_KEY_ADVICE = "Delete it and restart Clanki. Then connect your devices again.";

/** Two secret keys of 32 bytes in base64url: for the encrypted channels, and for the relay. */
export function getConnectSecrets({ dataDir }: AppConfig = getConfig()) {
  return {
    channel: loadOrCreateSecret(resolve(dataDir, "connect-channel-key"), CONNECT_KEY_ADVICE),
    relay: loadOrCreateSecret(resolve(dataDir, "connect-relay-key"), CONNECT_KEY_ADVICE),
  };
}

const CREDENTIAL_KEY_FILE = "credential-key";
const CREDENTIAL_KEY_ADVICE =
  "Restore it from a backup, or delete it. Then you only have to enter the app passwords of Gmail and iCloud and sign in to your MCP servers again; your mail and other data stay.";

export function getCredentialSecret(config: AppConfig): string {
  return loadOrCreateSecret(resolve(config.dataDir, CREDENTIAL_KEY_FILE), CREDENTIAL_KEY_ADVICE);
}

export function findCredentialSecret(config: AppConfig): string | null {
  return loadSecret(resolve(config.dataDir, CREDENTIAL_KEY_FILE), CREDENTIAL_KEY_ADVICE);
}
