import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify, stripVTControlCharacters } from "node:util";

import { z } from "zod";

import { AiError, toAiError } from "../errors.ts";
import type { ProviderStatus, SignInOptions } from "../types.ts";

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

export type ClaudeProgram = { path: string; env: Record<string, string> };

export function createClaudeEnvironment(extra: Record<string, string>): Record<string, string> {
  const passed = PASSED_VARIABLES.flatMap((name) => {
    const value = process.env[name];
    return value === undefined ? [] : [[name, value] as const];
  });
  return { ...Object.fromEntries(passed), ...extra };
}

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
    "Claude Code is not installed on the server. Install it from https://claude.com/claude-code.",
  );
}

export function assertSupportedVersion(output: string): void {
  const [major = 0, minor = 0, patch = 0] = output
    .trim()
    .split(/[.\s-]/)
    .map(Number);
  const [oldestMajor, oldestMinor, oldestPatch] = OLDEST_VERSION;
  if (major === oldestMajor && minor === oldestMinor && patch >= oldestPatch) {
    return;
  }
  throw new AiError(
    "unavailable",
    `This app needs Claude Code ${oldestMajor}.${oldestMinor}, version ${OLDEST_VERSION.join(".")} or newer. The server has ${output.trim() || "an unknown version"}. Run \`claude update\` on the server.`,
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
  assertSupportedVersion(output);
  return { path, env: options.env };
}

const authStatusSchema = z.object({
  loggedIn: z.boolean(),
  email: z.string().optional(),
  loginExpiresAt: z.coerce.date().optional(),
});

/** Asks Claude Code itself. We never look at its credentials. */
export async function readClaudeStatus({ path, env }: ClaudeProgram): Promise<ProviderStatus> {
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
    return { state: "signed-out", message: "Claude Code is not signed in on the server." };
  }
  return {
    state: "ready",
    ...(status.email ? { account: status.email } : {}),
    ...(status.loginExpiresAt ? { expiresAt: status.loginExpiresAt } : {}),
  };
}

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
    ...(signal ? { signal } : {}),
  });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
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
      onUrl(url);
      child.stdin.write(`${(await readCode()).trim()}\n`);
    };
    passOn().catch((error: unknown) => {
      failure = toAiError(error);
      child.kill();
    });
  });

  const exitCode = await exited;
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
