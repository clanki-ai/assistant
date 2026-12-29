import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseEnv } from "node:util";

export const LOCAL_SECRET_FILE = "local-secret";

type Variables = Record<string, string | undefined>;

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

/** One folder for each app, with its page in `index.html`. */
export function getAppsFolder(clankiHome: string): string {
  return join(clankiHome, "apps");
}

/** The virtual machine of `@clanki/vm`. Everything in it can be downloaded again. */
export function getVmFolder(clankiHome: string): string {
  return join(clankiHome, "vm");
}

/** Everything that starts from source calls this first, so a git worktree uses its own home. */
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
