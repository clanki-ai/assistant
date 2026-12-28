import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it, onTestFinished } from "vite-plus/test";

import { startServer } from "./index.ts";

const TIMEOUT_MS = 1_000;

function start(program: string, signal?: AbortSignal) {
  const home = mkdtempSync(join(tmpdir(), "clanki-server-process-"));
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
  const host = join(home, "host.mjs");
  writeFileSync(host, `process.once("disconnect", () => process.exit());\n${program}`);
  return startServer({
    host,
    entry: "",
    home,
    env: {},
    logFile: join(home, "server.log"),
    startTimeoutMs: TIMEOUT_MS,
    ...(signal ? { signal } : {}),
    answer: () => Promise.resolve(null),
  });
}

it("waits for a server that updates its database, however long that takes", async () => {
  const server = await start(`
    process.send("migrating");
    setTimeout(() => { process.send("migrated"); process.send("ready"); }, ${TIMEOUT_MS + 200});
  `);
  expect(server.isRunning()).toBe(true);
  await server.stop();
  expect(server.isRunning()).toBe(false);
});

it("gives up on a server that hangs after it updated its database", async () => {
  await expect(
    start(`process.send("migrating"); process.send("migrated"); setInterval(() => {}, 1000);`),
  ).rejects.toThrow("did not answer within 1 seconds");
});

it("ends a server that is still starting when it has to stop", async () => {
  await expect(
    start(`process.send("migrating"); setInterval(() => {}, 1000);`, AbortSignal.timeout(300)),
  ).rejects.toThrow("has to stop");
});
