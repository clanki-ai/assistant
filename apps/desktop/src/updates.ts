import {
  desktopUpdateRequestSchema,
  type DesktopUpdateReply,
} from "@clanki/contracts/api/desktop-update";
import { log } from "@clanki/contracts/log";
import { parseOrNull } from "@clanki/contracts/parse";

const FIRST_CHECK_MS = 15_000;
const CHECK_EVERY_MS = 4 * 60 * 60_000;

/** What this uses of `electron-updater`. */
type Updater = {
  logger: typeof log | null;
  setFeedURL: (feed: { provider: "generic"; url: string }) => void;
  on: (event: "update-downloaded", listener: (info: { version: string }) => void) => unknown;
  checkForUpdates: () => Promise<unknown>;
  quitAndInstall: () => void;
};

type Options = {
  updater: Updater;
  /** Instead of the releases on GitHub, to try an update out. */
  feed: string | null;
  /** A Mac that slept can have missed its check. */
  onWake: (check: () => void) => void;
  onDownloaded: () => void;
};

export type Updates = ReturnType<typeof watchForUpdates>;

/**
 * Downloads a newer version without asking. The updater installs it when the app quits, so
 * `install()` only makes that happen now, and opens the app again.
 */
export function watchForUpdates({ updater, feed, onWake, onDownloaded }: Options) {
  let version: string | null = null;
  // It also logs the errors that it emits.
  updater.logger = log;
  if (feed !== null) {
    updater.setFeedURL({ provider: "generic", url: feed });
  }
  updater.on("update-downloaded", (info) => {
    version = info.version;
    onDownloaded();
  });

  const check = () => {
    // Offline, for one. The next check tries again.
    updater.checkForUpdates().catch(() => {});
  };
  setTimeout(check, FIRST_CHECK_MS).unref();
  setInterval(check, CHECK_EVERY_MS).unref();
  onWake(check);

  return {
    /** The downloaded one. */
    getVersion: () => version,
    install: () => {
      if (version !== null) {
        updater.quitAndInstall();
      }
    },
  };
}

/** Without updates, which is from source, the answer is that there is none. */
export function answerUpdateRequest(
  message: unknown,
  current: string | null,
  updates: Updates | null,
): DesktopUpdateReply | null {
  const request = parseOrNull(desktopUpdateRequestSchema, message);
  if (!request) {
    return null;
  }
  if (request.action === "install" && updates) {
    // After the reply, because this quits the app.
    setImmediate(updates.install);
  }
  return {
    type: "update",
    id: request.id,
    state: { current, version: updates?.getVersion() ?? null },
  };
}
