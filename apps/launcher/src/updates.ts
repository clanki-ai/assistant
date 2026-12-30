/** Finds and downloads new versions. The launcher installs them. */
import { execFile } from "node:child_process";
import { existsSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { basename, join } from "node:path";

import { parseOrNull } from "@clanki/contracts/parse";
import { readReleaseNotes } from "@clanki/server-process/updates";
import * as Schema from "effect/Schema";

import { currentVersion, describeVersion, home, versionsFolder } from "./paths.ts";

const run = (program: string, args: string[]) =>
  new Promise<string>((resolve, reject) => {
    // `install.sh` reads the folder from there.
    const env = { ...process.env, CLANKI_HOME: home };
    execFile(program, args, { env }, (error, stdout) => {
      if (error) {
        reject(new Error(error.message));
      } else {
        resolve(stdout);
      }
    });
  });

const FIRST_CHECK_MS = 15_000;
const CHECK_EVERY_MS = 60 * 60_000;
/** The same as in `install.sh`. */
const RELEASE =
  process.env.CLANKI_DOWNLOAD_URL ??
  "https://github.com/clanki-ai/assistant/releases/latest/download";

/** `server-release.yml` writes it. An older launcher reads it too, so only add to it. */
const releaseSchema = Schema.fromJsonString(
  Schema.Struct({
    // The name of a folder too.
    version: Schema.String.check(Schema.isPattern(/^\d+\.\d+\.\d+$/)),
    /** As HTML. */
    notes: Schema.String,
    releasedAt: Schema.String,
  }),
);
type Release = typeof releaseSchema.Type;

const isNewer = (version: string, than: string) =>
  version.localeCompare(than, "en", { numeric: true }) > 0;

function deleteVersionsExcept(kept: string[]) {
  for (const version of readdirSync(versionsFolder)) {
    if (!kept.includes(version)) {
      rmSync(join(versionsFolder, version), { recursive: true, force: true });
    }
  }
}

/** Null when there is no newer version. */
async function downloadNewer(running: string): Promise<Release | null> {
  const release = parseOrNull(
    releaseSchema,
    await run("curl", ["-fsSL", "--max-time", "60", `${RELEASE}/clanki-server.json`]),
  );
  if (!release) {
    throw new Error(`${RELEASE}/clanki-server.json is not a release.`);
  }
  if (isNewer(release.version, running) && !existsSync(join(versionsFolder, release.version))) {
    // Of the version that runs, because the one of this launcher can be deleted by now.
    await run("sh", [describeVersion(running).installScript, "--download"]);
  }
  // Someone can have run `install.sh`, without `clanki setup` yet.
  deleteVersionsExcept([running, release.version, basename(realpathSync(currentVersion))]);
  return isNewer(release.version, running) && existsSync(join(versionsFolder, release.version))
    ? release
    : null;
}

export function watchForUpdates(getRunning: () => string) {
  let newer: Release | null = null;
  let looking: Promise<void> | null = null;

  const download = async () => {
    const running = getRunning();
    try {
      const release = await downloadNewer(running);
      // An update can have ended in the meantime.
      newer = running === getRunning() ? release : null;
    } catch (error) {
      // Offline, for one. The next check tries again.
      console.error("Could not get the newest version.", error);
    }
  };
  const check = () => {
    looking ??= download().finally(() => {
      looking = null;
    });
  };
  setTimeout(check, FIRST_CHECK_MS).unref();
  setInterval(check, CHECK_EVERY_MS).unref();

  const getVersion = () => (newer && isNewer(newer.version, getRunning()) ? newer.version : null);
  return {
    getVersion,
    getNotes: () => (newer && getVersion() ? readReleaseNotes(newer.notes) : null),
    getReleasedAt: () => (newer && getVersion() ? newer.releasedAt : null),
    isLooking: () => looking !== null,
    look: check,
  };
}
