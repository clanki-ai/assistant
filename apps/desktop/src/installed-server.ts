/** The server that `install.sh` of `apps/launcher` put on this computer, which runs without this app. */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

// oxlint-disable-next-line typescript/strict-void-return -- `execFile` has its own promise version
const run = promisify(execFile);

const getCommand = (home: string) => join(home, "server/current/clanki");

export const hasInstalledServer = (home: string) => existsSync(getCommand(home));

/** Starts it when it does not run. Gives its address once it listens. */
export async function startInstalledServer(home: string): Promise<string> {
  const { stdout } = await run(getCommand(home), ["start"]);
  return new URL(stdout.trim()).origin;
}
