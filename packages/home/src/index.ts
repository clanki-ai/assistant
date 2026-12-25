import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseEnv } from "node:util";

/** In the data folder. The server creates it, and the desktop app reads it to open a session. */
export const LOCAL_SECRET_FILE = "local-secret";

type Variables = Record<string, string | undefined>;

/**
 * Where Clanki keeps what belongs to the user of this machine, `~/.clanki` unless `CLANKI_HOME`
 * says otherwise:
 *
 *   data/                database and secrets, unless `DATA_DIR` moves them
 *   providers/<vendor>/  sign-ins with AI vendors
 *   logs/, desktop-profile/, .env  of the desktop app
 */
export function getClankiHome(env: Variables = process.env): string {
  const home = env.CLANKI_HOME?.trim();
  if (home) {
    return resolve(home);
  }
  if (env.VITEST) {
    throw new Error("Tests must set CLANKI_HOME, to stay away from the user's own data.");
  }
  return join(homedir(), ".clanki");
}

export function getProviderHome(vendor: string, clankiHome: string): string {
  return join(clankiHome, "providers", vendor);
}

/**
 * Takes `CLANKI_HOME` from the root `.env` of this checkout, unless it is set already. Everything
 * that starts from source calls this first, so that a git worktree with its own home (see
 * `scripts/setup-worktree.ts`) uses it for every command, whichever folder that runs in.
 */
export function loadCheckoutHome(
  env: Variables = process.env,
  file = join(import.meta.dirname, "../../../.env"),
): void {
  if (env.CLANKI_HOME?.trim() || !existsSync(file)) {
    return;
  }
  const home = parseEnv(readFileSync(file, "utf8")).CLANKI_HOME?.trim();
  if (home) {
    env.CLANKI_HOME = resolve(dirname(file), home);
  }
}
