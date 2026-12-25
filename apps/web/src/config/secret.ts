import { randomBytes } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";

/** What to do about a file that is refused. */
const ADVICE = "Delete it to generate a new secret.";

/** 32 random bytes in base64url. */
const SECRET = /^[\w-]{43}$/;

/**
 * Returns the secret stored in `file`, creating it on first use. Its permissions are what protects
 * it, so a file that others could have read or replaced is refused instead of repaired.
 */
export function loadOrCreateSecret(file: string, advice = ADVICE): string {
  const existing = loadSecret(file, advice);
  if (existing !== null) {
    return existing;
  }

  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const secret = randomBytes(32).toString("base64url");
  const created = openSync(file, "wx", 0o600);
  try {
    writeSync(created, `${secret}\n`);
  } finally {
    closeSync(created);
  }
  return secret;
}

/** Returns the secret stored in `file`, or null when there is none. */
export function loadSecret(file: string, advice = ADVICE): string | null {
  if (!lstatSync(file, { throwIfNoEntry: false })) {
    return null;
  }

  const opened = openWithoutFollowingLinks(file, advice);
  try {
    const { mode, uid } = fstatSync(opened);
    const isPrivate =
      process.platform === "win32" || ((mode & 0o077) === 0 && uid === process.getuid?.());
    if (!isPrivate) {
      throw new Error(`Other users of this computer may have read ${file}. ${advice}`);
    }
    const secret = readFileSync(opened, "utf8").trim();
    if (!SECRET.test(secret)) {
      throw new Error(`Secret file ${file} is empty or damaged. ${advice}`);
    }
    return secret;
  } finally {
    closeSync(opened);
  }
}

export function replaceSecret(file: string): void {
  rmSync(file, { force: true });
  loadOrCreateSecret(file);
}

function openWithoutFollowingLinks(file: string, advice: string): number {
  try {
    // Windows does not have the flag, which then counts as 0.
    return openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ELOOP") {
      throw new Error(`Secret file ${file} is a link. ${advice}`, {
        cause: error,
      });
    }
    throw error;
  }
}
