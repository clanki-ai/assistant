import { homedir } from "node:os";
import { join } from "node:path";

/** One version, as `scripts/build.ts` puts it together: this file is in the bundle in `launcher`. */
const version = join(import.meta.dirname, "..");
export const serverHost = join(version, "server/dist/host.mjs");
export const serverEntry = join(version, "server/dist/installed.mjs");
export const serverCommands = join(version, "server/dist/clanki.mjs");

/** Where `install.sh` puts everything, next to the data that it is for. */
export const programFolder = join(version, "../..");
export const home = join(programFolder, "..");
export const versionsFolder = join(programFolder, "versions");
/** A link to the version in use, so that the service needs no change for a new one. */
export const currentVersion = join(programFolder, "current");
export const command = join(homedir(), ".local/bin/clanki");

export const serverLog = join(home, "logs/server.log");
export const launcherLog = join(home, "logs/launcher.log");
