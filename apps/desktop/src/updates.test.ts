import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { watchForUpdates } from "./updates.ts";

vi.mock(import("@clanki/contracts/log"));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

type DownloadedInfo = { version: string; releaseDate: string; releaseNotes?: string };

function start(feed: string | null = null) {
  const downloaded = { tell: (_info: DownloadedInfo) => {} };
  const updater = {
    logger: null,
    setFeedURL: vi.fn<(feed: unknown) => void>(),
    on: (_event: "update-downloaded", listener: (info: DownloadedInfo) => void) => {
      downloaded.tell = listener;
    },
    checkForUpdates: vi.fn<() => Promise<{ downloadPromise?: Promise<unknown> } | null>>(() =>
      Promise.reject(new Error("Offline")),
    ),
    quitAndInstall: vi.fn<() => void>(),
  };
  const wake = { check: () => {} };
  const onDownloaded = vi.fn<() => void>();
  const updates = watchForUpdates({
    updater,
    feed,
    onWake: (check) => {
      wake.check = check;
    },
    onDownloaded,
  });
  const download = (version: string) =>
    downloaded.tell({
      version,
      releaseDate: "2026-01-02T03:04:05.000Z",
      releaseNotes: "<p>Faster &amp; nicer</p>",
    });
  return { updater, updates, wake, onDownloaded, download };
}

it("checks after the start, every hour and when the Mac wakes", async () => {
  const { updater, wake } = start();
  expect(updater.checkForUpdates).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(15_000);
  expect(updater.checkForUpdates).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(60 * 60_000);
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
  wake.check();
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(3);
});

it("reads the releases on GitHub unless it gets another feed", () => {
  expect(start().updater.setFeedURL).not.toHaveBeenCalled();
  expect(start("http://127.0.0.1:1234").updater.setFeedURL).toHaveBeenCalledWith({
    provider: "generic",
    url: "http://127.0.0.1:1234",
  });
});

it("installs only an update that is downloaded", () => {
  const { updater, updates, onDownloaded, download } = start();
  updates.install();
  expect(updates.getVersion()).toBeNull();
  expect(updater.quitAndInstall).not.toHaveBeenCalled();

  download("1.2.3");
  expect(onDownloaded).toHaveBeenCalledOnce();
  expect(updates.getVersion()).toBe("1.2.3");
  expect(updates.getNotes()).toBe("Faster & nicer");
  expect(updates.getReleasedAt()).toBe("2026-01-02T03:04:05.000Z");
  expect(updater.quitAndInstall).not.toHaveBeenCalled();

  updates.install();
  expect(updater.quitAndInstall).toHaveBeenCalledOnce();
});

it("looks when it is asked to, once at a time, until the download is done", async () => {
  const { updater, updates } = start();
  const download = Promise.withResolvers<null>();
  updater.checkForUpdates.mockResolvedValue({ downloadPromise: download.promise });

  updates.look();
  updates.look();
  await vi.advanceTimersByTimeAsync(1000);
  expect(updater.checkForUpdates).toHaveBeenCalledOnce();
  expect(updates.isLooking()).toBe(true);

  download.reject(new Error("Offline"));
  await vi.advanceTimersByTimeAsync(0);
  expect(updates.isLooking()).toBe(false);
  updates.look();
  expect(updater.checkForUpdates).toHaveBeenCalledTimes(2);
});
