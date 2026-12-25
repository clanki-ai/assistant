import { randomBytes } from "node:crypto";
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";

/**
 * Returns the secret stored in `file`, creating it on first use. Its permissions are what protects
 * it, so a file that others could have read or replaced is refused instead of repaired.
 */
export function loadOrCreateSecret(file: string): string {
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const created = openSync(file, "wx", 0o600);
    try {
      writeSync(created, `${randomBytes(32).toString("base64url")}\n`);
    } finally {
      closeSync(created);
    }
  }

  const opened = openWithoutFollowingLinks(file);
  try {
    const { mode, uid } = fstatSync(opened);
    const isPrivate =
      process.platform === "win32" || ((mode & 0o077) === 0 && uid === process.getuid?.());
    if (!isPrivate) {
      throw new Error(
        `Other users of this computer may have read ${file}. Delete it to generate a new secret.`,
      );
    }
    const secret = readFileSync(opened, "utf8").trim();
    if (!secret) {
      throw new Error(`Secret file ${file} is empty. Delete it to generate a new secret.`);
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

function openWithoutFollowingLinks(file: string): number {
  try {
    // Windows does not have the flag, which then counts as 0.
    return openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ELOOP") {
      throw new Error(`Secret file ${file} is a link. Delete it to generate a new secret.`, {
        cause: error,
      });
    }
    throw error;
  }
}
