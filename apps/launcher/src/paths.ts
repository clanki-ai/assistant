import { homedir } from "node:os";
import { basename, join } from "node:path";

/** The version of this file, which is in the bundle in `launcher`. */
const own = join(import.meta.dirname, "..");
export const ownVersion = basename(own);
export const serverCommands = join(own, "server/dist/clanki.mjs");

/** Where `install.sh` puts everything, next to the data that it is for. */
export const programFolder = join(own, "../..");
export const home = join(programFolder, "..");
export const versionsFolder = join(programFolder, "versions");
/** An older launcher starts newer versions, so `scripts/build.ts` must keep these where they are. */
export const describeVersion = (version: string) => ({
  node: join(versionsFolder, version, "node"),
  host: join(versionsFolder, version, "server/dist/host.mjs"),
  entry: join(versionsFolder, version, "server/dist/installed.mjs"),
  launcher: join(versionsFolder, version, "launcher/launcher.mjs"),
  installScript: join(versionsFolder, version, "launcher/install.sh"),
});
/** A link to the version in use, so that the service needs no change for a new one. */
export const currentVersion = join(programFolder, "current");
export const command = join(homedir(), ".local/bin/clanki");

export const serverLog = join(home, "logs/server.log");
export const launcherLog = join(home, "logs/launcher.log");
