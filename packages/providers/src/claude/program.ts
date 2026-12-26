import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import type { Readable } from "node:stream";
import { text } from "node:stream/consumers";
import { stripVTControlCharacters } from "node:util";

import type { ProviderStatus } from "@clanki/contracts/providers/status";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { z } from "zod";

import { ProviderFailed, ProviderUnavailable, SignInRequired } from "../errors.ts";
import type { SignInOptions } from "../types.ts";
import { DOES_NOT_START, processEnd, startProcess } from "./process.ts";

/**
 * The oldest Claude Code that has every option that `lockdown.ts` relies on. Older ones ignore some
 * of them without an error. The SDK itself is made for the version with its own patch number.
 */
const OLDEST_VERSION = [2, 1, 327] as const;

/** All that Claude Code gets from our environment, which also holds the secrets of the app. */
const PASSED_VARIABLES = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "LANG",
  "TMPDIR",
  "TEMP",
  "TMP",
  "CLAUDE_CONFIG_DIR",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  // Windows
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "SystemRoot",
  "ComSpec",
  "PATHEXT",
];

export type ClaudeProgram = { path: string; version: string; env: Record<string, string> };

export function createClaudeEnvironment(extra: Record<string, string>): Record<string, string> {
  const passed = PASSED_VARIABLES.flatMap((name) => {
    const value = process.env[name];
    return value === undefined ? [] : [[name, value] as const];
  });
  return { ...Object.fromEntries(passed), ...extra };
}

const canExecute = (path: string) =>
  Effect.promise(() =>
    access(path, constants.X_OK).then(
      () => true,
      () => false,
    ),
  );

/** @internal Exported for its tests. */
export const findProgram = Effect.gen(function* () {
  const name = process.platform === "win32" ? "claude.exe" : "claude";
  const directories = [
    ...(process.env.PATH ?? "").split(delimiter),
    // Where Anthropic's installer puts it, which is not in the PATH of every service.
    join(homedir(), ".local", "bin"),
  ];
  for (const directory of directories.filter(Boolean)) {
    const path = join(directory, name);
    if (yield* canExecute(path)) {
      return path;
    }
  }
  return yield* Effect.fail(
    new ProviderUnavailable(
      "Claude Code was not found on the server. Install it there from https://claude.com/claude-code.",
    ),
  );
});

/** Takes the output of `claude --version`. */
export function parseSupportedVersion(output: string): Result.Result<string, ProviderUnavailable> {
  const version = output.trim().split(/\s/)[0] ?? "";
  const [major = 0, minor = 0, patch = 0] = version.split(/[.-]/).map(Number);
  const [oldestMajor, oldestMinor, oldestPatch] = OLDEST_VERSION;
  if (major === oldestMajor && minor === oldestMinor && patch >= oldestPatch) {
    return Result.succeed(version);
  }
  const oldest = OLDEST_VERSION.join(".");
  const isNewer = major > oldestMajor || (major === oldestMajor && minor > oldestMinor);
  return Result.fail(
    new ProviderUnavailable(
      isNewer
        ? `The server has Claude Code ${version}, which this app does not support yet. It needs ${oldest} or a later ${oldestMajor}.${oldestMinor} version.`
        : `Claude Code on the server is too old: it is version ${version || "unknown"}, and this app needs ${oldest}. Run \`claude update\` on the server.`,
    ),
  );
}

/** Runs `claude` until it ends. */
const runProgram = Effect.fnUntraced(function* (
  { path, env }: Pick<ClaudeProgram, "path" | "env">,
  args: string[],
) {
  const child = yield* startProcess(() =>
    spawn(path, args, { env, stdio: ["ignore", "pipe", "ignore"] }),
  );
  const output = yield* Effect.promise(() => text(child.stdout));
  yield* processEnd(child);
  return { output, exitCode: child.exitCode };
}, Effect.scoped);

const orUnavailable = (limit: Duration.Input, message: string) =>
  Effect.timeoutOrElse({
    duration: limit,
    orElse: () => Effect.fail(new ProviderUnavailable(message)),
  });

/** Finds the user's own Claude Code and checks its version. */
export const openClaude = Effect.fnUntraced(function* (options: {
  path?: string | undefined;
  env: Record<string, string>;
}) {
  const { env } = options;
  const path = options.path ?? (yield* findProgram);
  const { output, exitCode } = yield* runProgram({ path, env }, ["--version"]).pipe(
    orUnavailable("15 seconds", DOES_NOT_START),
  );
  if (exitCode !== 0) {
    return yield* Effect.fail(new ProviderUnavailable(DOES_NOT_START));
  }
  const version = yield* Effect.fromResult(parseSupportedVersion(output));
  const program: ClaudeProgram = { path, version, env };
  return program;
});

const authStatusSchema = z.object({
  loggedIn: z.boolean(),
  /** Such as "claude.ai". Which ones exist is up to Claude Code. */
  authMethod: z.string().nullish(),
  email: z.string().nullish(),
  // Coercion turns null into 1970.
  loginExpiresAt: z.preprocess((value) => value ?? undefined, z.coerce.date().optional()),
});

/** Asks Claude Code itself. We never look at its credentials. */
export const readClaudeStatus = Effect.fnUntraced(function* (claude: ClaudeProgram) {
  const program = { name: "Claude Code", version: claude.version };
  const message = "Claude Code did not report whether it is signed in.";
  // Exits with an error code when signed out, and still prints the status.
  const { output } = yield* runProgram(claude, ["auth", "status", "--json"]).pipe(
    orUnavailable("30 seconds", message),
  );
  const status = yield* Effect.try({
    try: () => authStatusSchema.parse(JSON.parse(output)),
    catch: (cause) => new ProviderUnavailable(message, { cause }),
  });
  return status.loggedIn
    ? ({
        state: "ready",
        program,
        ...(status.authMethod ? { login: status.authMethod } : {}),
        ...(status.email ? { account: status.email } : {}),
        ...(status.loginExpiresAt ? { expiresAt: status.loginExpiresAt } : {}),
      } satisfies ProviderStatus)
    : ({
        state: "signed-out",
        program,
        message: "Claude Code is not signed in on the server.",
      } satisfies ProviderStatus);
});

const SIGN_IN_HOST = /(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/;

function findSignInUrl(output: string): string | undefined {
  // Only whole lines, because a page address can arrive in pieces.
  const lines = output.slice(0, output.lastIndexOf("\n") + 1);
  return stripVTControlCharacters(lines)
    .match(/https:\/\/\S+/g)
    ?.find((url) => SIGN_IN_HOST.test(URL.parse(url)?.hostname ?? ""));
}

const signInUrl = (stdout: Readable) =>
  Effect.callback<string>((resume) => {
    let output = "";
    // Goes on after the page, because Claude Code can end when nobody reads what it prints.
    stdout.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
      const url = findSignInUrl(output);
      if (url) {
        resume(Effect.succeed(url));
      }
    });
  });

/** Runs Claude Code's own sign-in, and only passes on the page and the code the user got there. */
export const signInToClaude = Effect.fn("signInToClaude")(function* (
  { path, env }: ClaudeProgram,
  { onUrl, readCode }: SignInOptions,
) {
  const child = yield* startProcess(() =>
    spawn(path, ["auth", "login", "--claudeai"], {
      // Makes it print the page instead of opening a browser on the server.
      env: { ...env, BROWSER: "true" },
      stdio: ["pipe", "pipe", "ignore"],
    }),
  );
  // The user can close the page while it still waits for the code.
  child.stdin.on("error", () => {});

  const passOn = Effect.gen(function* () {
    const url = yield* signInUrl(child.stdout);
    yield* Effect.tryPromise({
      try: async () => onUrl(url),
      catch: (cause) => new ProviderFailed("The sign-in page could not be shown.", { cause }),
    });
    const code = yield* Effect.promise(() => readCode());
    child.stdin.write(`${code.trim()}\n`);
    return yield* Effect.never;
  });
  yield* Effect.raceFirst(processEnd(child), passOn);
  if (child.exitCode !== 0) {
    return yield* Effect.fail(new SignInRequired("The Claude sign-in did not finish. Try again."));
  }
}, Effect.scoped);

export const signOutOfClaude = Effect.fnUntraced(function* (program: ClaudeProgram) {
  const message = "Claude Code did not sign out in time.";
  const { exitCode } = yield* runProgram(program, ["auth", "logout"]).pipe(
    orUnavailable("30 seconds", message),
  );
  if (exitCode !== 0) {
    return yield* Effect.die(new Error(`\`claude auth logout\` ended with code ${exitCode}`));
  }
});
