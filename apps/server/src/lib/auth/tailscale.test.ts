import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { TailscaleState } from "@clanki/contracts/api/tailscale";
import { openTestDatabase } from "@clanki/db/testing";

import { runEffect, stopServices } from "#/lib/services.ts";

import {
  getPhoneAddress,
  getTrustedOrigins,
  loadPhoneAddress,
  savePhoneAddress,
} from "./phone-address.ts";
import { runTailscale } from "./tailscale.ts";

const ADDRESS = "https://mac.example.ts.net";
const OFF = { isOn: false, address: null, problem: null };
const ON = { isOn: true, address: ADDRESS, problem: null };

const isDesktopApp = vi.fn<() => boolean>();
vi.mock(import("#/config/index.ts"), async (importOriginal) => {
  const original = await importOriginal();
  const config = original.parseConfig({ CLANKI_HOME: "/nonexistent" });
  return { ...original, getConfig: () => ({ ...config, isDesktopApp: isDesktopApp() }) };
});

let database: Awaited<ReturnType<typeof openTestDatabase>>;
beforeEach(async () => {
  isDesktopApp.mockReturnValue(true);
  database = await openTestDatabase();
});
afterEach(async () => {
  await stopServices();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  database.dispose();
});

type Action = "check" | "on" | "off";
/** Asks with `answer` in the place of the desktop app. */
const runWith = (action: Action, answer: (action: Action) => Promise<TailscaleState>) =>
  runEffect(runTailscale(action, (asked) => Effect.promise(() => answer(asked))));
const run = (action: Action, state: TailscaleState) =>
  runWith(action, () => Promise.resolve(state));

it("keeps the address for phones the same as that of the switch", async () => {
  await run("on", ON);
  expect(await runEffect(getPhoneAddress)).toBe(ADDRESS);
  await run("check", { ...ON, address: "https://new.example.ts.net" });
  expect(await runEffect(getPhoneAddress)).toBe("https://new.example.ts.net");
  await run("check", { ...OFF, problem: "public" });
  expect(await runEffect(getPhoneAddress)).toBeNull();
});

it.each<[string, "check" | "on", () => Promise<TailscaleState>]>([
  ["a problem", "check", () => Promise.resolve({ ...ON, address: null, problem: "stopped" })],
  ["a public address", "on", () => Promise.resolve({ ...OFF, problem: "public" })],
  ["no answer", "check", () => Promise.reject(new Error("No answer"))],
])("trusts no address after %s", async (_name, action, ask) => {
  await run("on", ON);
  await runWith(action, ask).catch(() => {});
  expect(await runEffect(getPhoneAddress)).toBeNull();
  await run("check", ON);
  expect(await runEffect(getPhoneAddress)).toBe(ADDRESS);
});

it("stays off when an earlier check answers later", async () => {
  await run("on", ON);
  const { promise, resolve } = Promise.withResolvers<TailscaleState>();
  const check = runWith("check", () => promise);
  const askOff = vi.fn<() => Promise<TailscaleState>>(() => Promise.resolve(OFF));
  const off = runWith("off", askOff);
  expect(await runEffect(getPhoneAddress)).toBeNull();
  await Promise.resolve();
  expect(askOff).not.toHaveBeenCalled();

  resolve(ON);
  await Promise.all([check, off]);
  expect(askOff).toHaveBeenCalledOnce();
  expect(await runEffect(getPhoneAddress)).toBeNull();
});

it("stays off when an earlier check answers while Tailscale has yet to stop", async () => {
  await run("on", ON);
  const [checked, stopped] = [
    Promise.withResolvers<TailscaleState>(),
    Promise.withResolvers<TailscaleState>(),
  ];
  const check = runWith("check", () => checked.promise);
  const off = runWith("off", () => stopped.promise);

  checked.resolve(ON);
  await check;
  expect(await runEffect(getPhoneAddress)).toBeNull();
  stopped.resolve(OFF);
  await off;
});

it("refuses phones before Tailscale is asked to stop, whatever comes of that", async () => {
  await run("on", ON);
  const addresses: Array<string | null> = [];
  const off = runWith("off", async () => {
    addresses.push(await runEffect(getPhoneAddress));
    throw new Error("No answer");
  });
  await expect(off).rejects.toThrow("No answer");
  expect([...addresses, await runEffect(getPhoneAddress)]).toStrictEqual([null, null]);
});

it("checks again, less and less often, until it works or is turned off", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const STOPPED: TailscaleState = { isOn: true, address: null, problem: "stopped" };
  const ask = vi.fn<(action: string) => Promise<TailscaleState>>(() => Promise.resolve(STOPPED));
  /** How often it asks in this time. */
  const countChecks = async (seconds: number) => {
    ask.mockClear();
    await vi.advanceTimersByTimeAsync(seconds * 1000);
    return ask.mock.calls.length;
  };

  await runWith("check", ask);
  // After 5, 15, 35, 75, 155 and 315 seconds, and then every 5 minutes.
  expect([await countChecks(4), await countChecks(1), await countChecks(310)]).toStrictEqual([
    0, 1, 5,
  ]);
  expect(await countChecks(3_000)).toBe(10);

  ask.mockResolvedValue(ON);
  expect(await countChecks(3_000)).toBe(1);
  expect(await runEffect(getPhoneAddress)).toBe(ADDRESS);

  ask.mockResolvedValue(STOPPED);
  await runWith("check", ask);
  await run("off", OFF);
  expect(await countChecks(3_000)).toBe(0);
});

it("never changes the address that the owner entered", async () => {
  const typed = "https://hand.example.com";
  await runEffect(savePhoneAddress(typed));
  await run("on", ON);
  expect(await runEffect(getPhoneAddress)).toBe(ADDRESS);
  expect(await runEffect(getTrustedOrigins)).toStrictEqual(
    expect.arrayContaining([ADDRESS, typed]),
  );

  await run("check", { ...ON, address: null, problem: "stopped" });
  await run("off", OFF);
  await runEffect(loadPhoneAddress);
  expect(await runEffect(getPhoneAddress)).toBe(typed);
  expect(await runEffect(getTrustedOrigins)).not.toContain(ADDRESS);
});

it("asks nothing once the desktop app is gone", async () => {
  const send = vi.fn<() => void>();
  const gone: unknown = Object.assign(Object.create(process), { connected: false, send });
  vi.stubGlobal("process", gone);
  await expect(runEffect(runTailscale("check"))).rejects.toThrow("The desktop app is gone");
  expect(send).not.toHaveBeenCalled();
});

it("takes only the answer to its own question, and waits 90 seconds for that", async () => {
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
  const reply = (id: number) => {
    for (const listener of listeners) {
      listener({ type: "tailscale", id, state: ON });
    }
  };

  const answered = runEffect(runTailscale("on"));
  await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
  const id = send.mock.lastCall?.[0].id ?? 0;
  reply(id + 1);
  expect(await runEffect(getPhoneAddress)).toBeNull();
  reply(id);
  expect(await answered).toStrictEqual(ON);
  expect(await runEffect(getPhoneAddress)).toBe(ADDRESS);

  const silent = runEffect(runTailscale("check")).catch((error: unknown) => error);
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  await vi.advanceTimersByTimeAsync(90_000);
  expect(await silent).toMatchObject({ status: 504 });
  expect(await runEffect(getPhoneAddress)).toBeNull();
  expect(listeners.size).toBe(0);
});

it("does nothing without the desktop app", async () => {
  isDesktopApp.mockReturnValue(false);
  expect(await run("on", ON)).toBeNull();
  expect(await runEffect(getPhoneAddress)).toBeNull();
});
