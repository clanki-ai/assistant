import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** Returns the secret stored in `file`, creating it (owner-readable only) on first use. */
export function loadOrCreateSecret(file: string): string {
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    writeFileSync(file, `${randomBytes(32).toString("base64")}\n`, { mode: 0o600, flag: "wx" });
  }

  const secret = readFileSync(file, "utf8").trim();
  if (!secret) {
    throw new Error(`Secret file ${file} is empty. Delete it to generate a new secret.`);
  }
  return secret;
}
