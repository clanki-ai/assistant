/** The server of this computer, which `apps/launcher` runs as a service, without this app. */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

import { log } from "@clanki/contracts/log";

import { findFreePort } from "./port.ts";

// oxlint-disable-next-line typescript/strict-void-return -- `execFile` has its own promise version
const run = promisify(execFile);

const getCommand = (home: string) => join(home, "server/current/clanki");

export const hasInstalledServer = (home: string) => existsSync(getCommand(home));

/** `script` is `install.sh` of `apps/launcher`, which downloads the newest version. */
export async function installServer(home: string, script: string): Promise<void> {
  const settings = join(home, ".env");
  if (!existsSync(settings)) {
    // Its own default is a port that many programs use.
    mkdirSync(home, { recursive: true, mode: 0o700 });
    writeFileSync(settings, `PORT=${await findFreePort()}\n`, { mode: 0o600 });
  }
  try {
    await run("/bin/sh", [script], { env: { ...process.env, CLANKI_HOME: home } });
  } catch (error) {
    log.error(error);
    throw new Error("Check that this computer is online, and try again.", { cause: error });
  }
}

/** Starts it when it does not run. Gives its address once it listens. */
export async function startInstalledServer(home: string): Promise<string> {
  try {
    const { stdout } = await run(getCommand(home), ["start"]);
    return new URL(stdout.trim()).origin;
  } catch (error) {
    log.error(error);
    throw new Error("Its server does not start. Try again, or restart this computer.", {
      cause: error,
    });
  }
}
