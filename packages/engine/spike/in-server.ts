/** Throwaway: the engine inside the real server, next to its database. Two starts, one run. */
import { join } from "node:path";

import { startWorker } from "./worker.ts";

export async function runSpikeInServer(dataDir: string): Promise<void> {
  const worker = await startWorker({
    file: join(dataDir, "workflows.db"),
    settings: "chosen",
    actions: [
      { do: "sql", query: "SELECT sqlite_version() AS sqlite" },
      { do: "demo", id: "in-server", options: { slowMs: 500, sleepMs: 25_000, approval: true } },
      { do: "wait", ms: 30_000 },
      { do: "approve", id: "in-server" },
      { do: "wait", ms: 2000 },
      { do: "poll", id: "in-server" },
    ],
  });
  await worker.done;
}
