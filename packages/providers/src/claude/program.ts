import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify, stripVTControlCharacters } from "node:util";

import type { ProviderStatus } from "@clanki/contracts/providers/status";
import { z } from "zod";

import { AiError, toAiError } from "../errors.ts";
import type { SignInOptions } from "../types.ts";

// oxlint-disable-next-line typescript/strict-void-return -- `execFile` has its own promise version
const run = promisify(execFile);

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

/** @internal Exported for its tests. */
export async function findProgram(): Promise<string> {
  const name = process.platform === "win32" ? "claude.exe" : "claude";
  const directories = [
    ...(process.env.PATH ?? "").split(delimiter),
    // Where Anthropic's installer puts it, which is not in the PATH of every service.
    join(homedir(), ".local", "bin"),
  ];
  for (const directory of directories.filter(Boolean)) {
    const path = join(directory, name);
    try {
      await access(path, constants.X_OK);
      return path;
    } catch {
      // Look in the next one.
    }
  }
  throw new AiError(
    "unavailable",
    "Claude Code was not found on the server. Install it there from https://claude.com/claude-code.",
  );
}

/** Takes the output of `claude --version`. */
export function parseSupportedVersion(output: string): string {
  const version = output.trim().split(/\s/)[0] ?? "";
  const [major = 0, minor = 0, patch = 0] = version.split(/[.-]/).map(Number);
  const [oldestMajor, oldestMinor, oldestPatch] = OLDEST_VERSION;
  if (major === oldestMajor && minor === oldestMinor && patch >= oldestPatch) {
    return version;
  }
  const oldest = OLDEST_VERSION.join(".");
  const isNewer = major > oldestMajor || (major === oldestMajor && minor > oldestMinor);
  throw new AiError(
    "unavailable",
    isNewer
      ? `The server has Claude Code ${version}, which this app does not support yet. It needs ${oldest} or a later ${oldestMajor}.${oldestMinor} version.`
      : `Claude Code on the server is too old: it is version ${version || "unknown"}, and this app needs ${oldest}. Run \`claude update\` on the server.`,
  );
}

/** Finds the user's own Claude Code and checks its version. */
export async function openClaude(options: {
  path?: string | undefined;
  env: Record<string, string>;
}): Promise<ClaudeProgram> {
  const path = options.path ?? (await findProgram());
  let output: string;
  try {
    ({ stdout: output } = await run(path, ["--version"], { env: options.env, timeout: 15_000 }));
  } catch (error) {
    throw new AiError("unavailable", "Claude Code does not start on the server.", { cause: error });
  }
  return { path, version: parseSupportedVersion(output), env: options.env };
}

const authStatusSchema = z.object({
  loggedIn: z.boolean(),
  /** Such as "claude.ai". Which ones exist is up to Claude Code. */
  authMethod: z.string().nullish(),
  email: z.string().nullish(),
  // Coercion turns null into 1970.
  loginExpiresAt: z.preprocess((value) => value ?? undefined, z.coerce.date().optional()),
});

/** Asks Claude Code itself. We never look at its credentials. */
export async function readClaudeStatus({
  path,
  version,
  env,
}: ClaudeProgram): Promise<ProviderStatus> {
  const program = { name: "Claude Code", version };
  // Exits with an error code when signed out, and still prints the status.
  const output = await run(path, ["auth", "status", "--json"], { env, timeout: 30_000 }).then(
    ({ stdout }) => stdout,
    (error: unknown) => z.object({ stdout: z.string() }).safeParse(error).data?.stdout ?? "",
  );
  let status: z.infer<typeof authStatusSchema>;
  try {
    status = authStatusSchema.parse(JSON.parse(output));
  } catch (error) {
    throw new AiError("unavailable", "Claude Code did not report whether it is signed in.", {
      cause: error,
    });
  }
  if (!status.loggedIn) {
    return {
      state: "signed-out",
      program,
      message: "Claude Code is not signed in on the server.",
    };
  }
  return {
    state: "ready",
    program,
    ...(status.authMethod ? { login: status.authMethod } : {}),
    ...(status.email ? { account: status.email } : {}),
    ...(status.loginExpiresAt ? { expiresAt: status.loginExpiresAt } : {}),
  };
}

/** How long Claude Code gets to exit by itself. */
const EXIT_LIMIT_MS = 2_000;

const SIGN_IN_HOST = /(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/;

function findSignInUrl(output: string): string | undefined {
  // Only whole lines, because a page address can arrive in pieces.
  const lines = output.slice(0, output.lastIndexOf("\n") + 1);
  return stripVTControlCharacters(lines)
    .match(/https:\/\/\S+/g)
    ?.find((url) => SIGN_IN_HOST.test(URL.parse(url)?.hostname ?? ""));
}

/** Runs Claude Code's own sign-in, and only passes on the page and the code the user got there. */
export async function signInToClaude(
  { path, env }: ClaudeProgram,
  { onUrl, readCode, signal }: SignInOptions,
): Promise<void> {
  const child = spawn(path, ["auth", "login", "--claudeai"], {
    // Makes it print the page instead of opening a browser on the server.
    env: { ...env, BROWSER: "true" },
    stdio: ["pipe", "pipe", "ignore"],
  });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", resolve);
  });
  let killTimer: NodeJS.Timeout | undefined;
  const end = () => {
    child.kill();
    killTimer ??= setTimeout(() => {
      child.kill("SIGKILL");
    }, EXIT_LIMIT_MS);
  };
  signal?.addEventListener("abort", end, { once: true });
  if (signal?.aborted) {
    end();
  }
  // The user can close the page while it still waits for the code.
  child.stdin.on("error", () => {});

  let output = "";
  let shown = false;
  let failure: AiError | undefined;
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    output += chunk;
    const url = shown ? undefined : findSignInUrl(output);
    if (!url) {
      return;
    }
    shown = true;
    // An error thrown in this listener would end the whole server.
    const passOn = async () => {
      await onUrl(url);
      child.stdin.write(`${(await readCode()).trim()}\n`);
    };
    passOn().catch((error: unknown) => {
      failure = toAiError(error);
      end();
    });
  });

  const exitCode = await exited.finally(() => {
    clearTimeout(killTimer);
    signal?.removeEventListener("abort", end);
  });
  signal?.throwIfAborted();
  if (failure) {
    throw failure;
  }
  if (exitCode !== 0) {
    throw new AiError("sign-in-required", "The Claude sign-in did not finish. Try again.");
  }
}

export async function signOutOfClaude({ path, env }: ClaudeProgram): Promise<void> {
  await run(path, ["auth", "logout"], { env, timeout: 30_000 });
}
