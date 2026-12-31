import { afterEach, expect, it, vi } from "vite-plus/test";

import { setUpTestDatabase } from "@clanki/db/testing";

import { runEffect, stopServices } from "#/lib/services.ts";

import { runDesktopUpdate } from "./desktop-update.ts";

const STATE = { current: "1.0.0", version: null, notes: null, releasedAt: null, isLooking: false };

vi.mock(import("#/config/index.ts"), async (importOriginal) => {
  const original = await importOriginal();
  const config = original.parseConfig({ CLANKI_HOME: "/nonexistent" });
  return { ...original, getConfig: () => ({ ...config, isInstalled: true }) };
});

setUpTestDatabase();
afterEach(async () => {
  await stopServices();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("asks nothing once the launcher is gone", async () => {
  const send = vi.fn<() => void>();
  const gone: unknown = Object.assign(Object.create(process), { connected: false, send });
  vi.stubGlobal("process", gone);
  await expect(runEffect(runDesktopUpdate("check"))).rejects.toThrow(
    "The program that started Clanki is gone",
  );
  expect(send).not.toHaveBeenCalled();
});

it("takes only the answer to its own question, and waits 10 seconds for that", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const listeners = new Set<(message: unknown) => void>();
  const send = vi.fn<(question: { id: number }) => void>();
  const connected: unknown = Object.assign(Object.create(process), {
    connected: true,
    send,
    on: (_name: string, listener: (message: unknown) => void) => listeners.add(listener),
    off: (_name: string, listener: (message: unknown) => void) => listeners.delete(listener),
  });
  vi.stubGlobal("process", connected);
  const reply = (id: number, current: string) => {
    for (const listener of listeners) {
      listener({ type: "update", id, state: { ...STATE, current } });
    }
  };

  const answered = runEffect(runDesktopUpdate("check"));
  await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
  const id = send.mock.lastCall?.[0].id ?? 0;
  reply(id + 1, "9.9.9");
  reply(id, "1.0.0");
  expect(await answered).toMatchObject({ current: "1.0.0" });

  const silent = runEffect(runDesktopUpdate("check")).catch((error: unknown) => error);
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await silent).toMatchObject({ status: 504 });
  expect(listeners.size).toBe(0);
});
