import { homedir } from "node:os";
import { join, resolve } from "node:path";

/**
 * Where Clanki keeps what belongs to the user of this machine, not to one checkout:
 *
 *   providers/<vendor>/  sign-ins with AI vendors
 *   data/                database and auth secret of an installed app
 *   logs/
 */
export function getClankiHome(env: NodeJS.ProcessEnv = process.env): string {
  if (env.CLANKI_HOME) {
    return resolve(env.CLANKI_HOME);
  }
  if (env.VITEST) {
    throw new Error("Tests must set CLANKI_HOME, to stay away from the user's own sign-ins.");
  }
  return join(homedir(), ".clanki");
}

export function getProviderHome(vendor: string, clankiHome: string): string {
  return join(clankiHome, "providers", vendor);
}
