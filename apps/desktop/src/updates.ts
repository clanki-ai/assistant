import { log } from "@clanki/contracts/log";
import { readReleaseNotes } from "@clanki/server-process/updates";

const FIRST_CHECK_MS = 15_000;
const CHECK_EVERY_MS = 60 * 60_000;

/** The notes are a list only when the updater is asked for those of every version in between. */
type UpdateInfo = {
  version: string;
  releaseDate: string;
  releaseNotes?: string | unknown[] | null;
};

/** What this uses of `electron-updater`. */
type Updater = {
  logger: typeof log | null;
  setFeedURL: (feed: { provider: "generic"; url: string }) => void;
  on: (event: "update-downloaded", listener: (info: UpdateInfo) => void) => unknown;
  checkForUpdates: () => Promise<{ downloadPromise?: Promise<unknown> | null } | null>;
  quitAndInstall: () => void;
};

type Options = {
  updater: Updater;
  /** Instead of the releases on GitHub, to try an update out. */
  feed: string | null;
  /** A Mac that slept can have missed its check. */
  onWake: (check: () => void) => void;
  onDownloaded: () => void;
  /** Right before the app quits for it. */
  onInstall: () => void;
};

export type Updates = ReturnType<typeof watchForUpdates>;

/**
 * Downloads a newer version without asking. The updater installs it when the app quits, so
 * `install()` only makes that happen now, and opens the app again.
 */
export function watchForUpdates({ updater, feed, onWake, onDownloaded, onInstall }: Options) {
  let version: string | null = null;
  let notes: string | null = null;
  let releasedAt: string | null = null;
  let looking: Promise<void> | null = null;
  // It also logs the errors that it emits.
  updater.logger = log;
  if (feed !== null) {
    updater.setFeedURL({ provider: "generic", url: feed });
  }
  updater.on("update-downloaded", (info) => {
    version = info.version;
    notes = typeof info.releaseNotes === "string" ? readReleaseNotes(info.releaseNotes) : null;
    releasedAt = info.releaseDate;
    onDownloaded();
  });

  const download = async () => {
    try {
      const found = await updater.checkForUpdates();
      await found?.downloadPromise;
    } catch {
      // Offline, for one. The next check tries again.
    }
  };
  const check = () => {
    looking ??= download().finally(() => {
      looking = null;
    });
  };
  setTimeout(check, FIRST_CHECK_MS).unref();
  setInterval(check, CHECK_EVERY_MS).unref();
  onWake(check);

  return {
    /** The downloaded one. */
    getVersion: () => version,
    getNotes: () => notes,
    getReleasedAt: () => releasedAt,
    isLooking: () => looking !== null,
    look: check,
    install: () => {
      if (version !== null) {
        onInstall();
        updater.quitAndInstall();
      }
    },
  };
}
