/**
 * What the service of the system runs: the server, as a child. Keep this small, because an update of the
 * server does not replace the launcher that runs.
 */
import { startServer, type Server } from "@clanki/server-process";

import { home, serverEntry, serverHost, serverLog } from "./paths.ts";

let server: Server | undefined;
const state = { isStopping: false };

async function stop() {
  state.isStopping = true;
  // One that is still starting ends when this process does.
  await server?.stop();
  process.exit(0);
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());

try {
  server = await startServer({
    host: serverHost,
    entry: serverEntry,
    home,
    env: {},
    logFile: serverLog,
    answer: () => Promise.resolve(null),
  });
  await server.exited;
} catch (error) {
  console.error(error);
}
// The system starts it again after a while.
if (!state.isStopping) {
  console.error(`The server stopped by itself. Its log is ${serverLog}`);
  process.exit(1);
}
