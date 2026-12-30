/**
 * What the service of the system runs: the server, as a child. An update starts the new server from
 * here, to go back when that fails. Once it works, the launcher of the new version takes over.
 */
import { renameSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";

import { startServer, type Server } from "@clanki/server-process";
import { answerUpdateRequest } from "@clanki/server-process/updates";

import { deleteCopy, restoreDatabase, saveDatabase } from "./database-copy.ts";
import { currentVersion, describeVersion, home, ownVersion, serverLog } from "./paths.ts";
import { watchForUpdates } from "./updates.ts";

/** How long a new version may take, apart from updating the database. */
const UPDATE_TIMEOUT_MS = 60_000;

const stopping = new AbortController();
// This stopped halfway an update, such as by a power cut.
let hasFailed = restoreDatabase(home);
let server: Promise<Server> | undefined;
let isUpdating = false;
const updates = watchForUpdates();

function start(version: string, startTimeoutMs?: number): Promise<Server> {
  const { node, host, entry } = describeVersion(version);
  return startServer({
    host,
    entry,
    home,
    env: { LAUNCHER: "1" },
    logFile: serverLog,
    // Or it could still change the database that the next launcher has put back.
    isInSameGroup: true,
    execPath: node,
    signal: stopping.signal,
    ...(startTimeoutMs === undefined ? {} : { startTimeoutMs }),
    answer: (message) =>
      Promise.resolve(
        answerUpdateRequest(message, ownVersion, {
          ...updates,
          hasFailed: () => hasFailed,
          install,
        }),
      ),
  });
}

function setCurrentVersion(version: string) {
  const link = `${currentVersion}.new`;
  rmSync(link, { force: true });
  symlinkSync(join("versions", version), link);
  renameSync(link, currentVersion);
}

async function update(old: Server, version: string): Promise<Server> {
  await old.stop();
  let updated: Server | undefined;
  try {
    saveDatabase(home);
    updated = await start(version, UPDATE_TIMEOUT_MS);
    setCurrentVersion(version);
  } catch (error) {
    await updated?.stop();
    // The next start of the service puts the copy back.
    stopping.signal.throwIfAborted();
    console.error(`Version ${version} did not start, so ${ownVersion} goes on.`, error);
    restoreDatabase(home);
    hasFailed = true;
    return start(ownVersion);
  }
  deleteCopy(home);
  // Until the new launcher answers, apps hear the old version, so they wait for this too.
  await updated.stop();
  if (!stopping.signal.aborted) {
    const { node, launcher } = describeVersion(version);
    // In the same process, so for the system the service goes on. Windows has no such thing, nor this service.
    process.execve?.(node, [node, launcher], process.env);
  }
  return updated;
}

/** Again after it failed, too. */
function install() {
  const version = updates.getVersion();
  if (version === null || isUpdating || !server) {
    return;
  }
  isUpdating = true;
  hasFailed = false;
  server = server
    .then((current) => update(current, version))
    .finally(() => {
      isUpdating = false;
    });
}

async function stop() {
  stopping.abort();
  await server?.then(
    (current) => current.stop(),
    () => {},
  );
  process.exit(0);
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());

try {
  let current: Server | undefined;
  server = start(ownVersion);
  // An update puts another one in its place.
  while (current !== (await server)) {
    current = await server;
    await current.exited;
  }
} catch (error) {
  console.error(error);
}
// The system starts it again after a while.
if (!stopping.signal.aborted) {
  console.error(`The server stopped by itself. Its log is ${serverLog}`);
  process.exit(1);
}
