import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { TailscaleState } from "@clanki/contracts/api/tailscale";
import { openTestDatabase } from "@clanki/db/testing";

import {
  getPhoneAddress,
  getTrustedOrigins,
  loadPhoneAddress,
  savePhoneAddress,
  setTailscaleAddress,
} from "./phone-address.ts";
import { runTailscale, stopTailscaleRetries } from "./tailscale.ts";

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
  await savePhoneAddress(database.db, null);
  setTailscaleAddress(null);
});
afterEach(() => {
  stopTailscaleRetries();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  database.dispose();
});

const run = (action: "check" | "on" | "off", state: TailscaleState) =>
  runTailscale(action, () => Promise.resolve(state));

it("keeps the address for phones the same as that of the switch", async () => {
  await run("on", ON);
  expect(getPhoneAddress()).toBe(ADDRESS);
  await run("check", { ...ON, address: "https://new.example.ts.net" });
  expect(getPhoneAddress()).toBe("https://new.example.ts.net");
  await run("check", { ...OFF, problem: "public" });
  expect(getPhoneAddress()).toBeNull();
});

it.each<[string, "check" | "on", () => Promise<TailscaleState>]>([
  ["a problem", "check", () => Promise.resolve({ ...ON, address: null, problem: "stopped" })],
  ["a public address", "on", () => Promise.resolve({ ...OFF, problem: "public" })],
  ["no answer", "check", () => Promise.reject(new Error("No answer"))],
])("trusts no address after %s", async (_name, action, ask) => {
  await run("on", ON);
  await runTailscale(action, ask).catch(() => {});
  expect(getPhoneAddress()).toBeNull();
  await run("check", ON);
  expect(getPhoneAddress()).toBe(ADDRESS);
});

it("stays off when an earlier check answers later", async () => {
  await run("on", ON);
  const { promise, resolve } = Promise.withResolvers<TailscaleState>();
  const check = runTailscale("check", () => promise);
  const askOff = vi.fn<() => Promise<TailscaleState>>(() => Promise.resolve(OFF));
  const off = runTailscale("off", askOff);
  expect(getPhoneAddress()).toBeNull();
  await Promise.resolve();
  expect(askOff).not.toHaveBeenCalled();

  resolve(ON);
  await Promise.all([check, off]);
  expect(askOff).toHaveBeenCalledOnce();
  expect(getPhoneAddress()).toBeNull();
});

it("refuses phones before Tailscale is asked to stop, whatever comes of that", async () => {
  await run("on", ON);
  const addresses: Array<string | null> = [];
  const off = runTailscale("off", () => {
    addresses.push(getPhoneAddress());
    return Promise.reject(new Error("No answer"));
  });
  await expect(off).rejects.toThrow("No answer");
  expect([...addresses, getPhoneAddress()]).toStrictEqual([null, null]);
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

  await runTailscale("check", ask);
  // After 5, 15, 35, 75, 155 and 315 seconds, and then every 5 minutes.
  expect([await countChecks(4), await countChecks(1), await countChecks(310)]).toStrictEqual([
    0, 1, 5,
  ]);
  expect(await countChecks(3_000)).toBe(10);

  ask.mockResolvedValue(ON);
  expect(await countChecks(3_000)).toBe(1);
  expect(getPhoneAddress()).toBe(ADDRESS);

  ask.mockResolvedValue(STOPPED);
  await runTailscale("check", ask);
  await run("off", OFF);
  expect(await countChecks(3_000)).toBe(0);
});

it("never changes the address that the owner entered", async () => {
  const typed = "https://hand.example.com";
  await savePhoneAddress(database.db, typed);
  await run("on", ON);
  expect(getPhoneAddress()).toBe(ADDRESS);
  expect(getTrustedOrigins()).toStrictEqual(expect.arrayContaining([ADDRESS, typed]));

  await run("check", { ...ON, address: null, problem: "stopped" });
  await run("off", OFF);
  await loadPhoneAddress(database.db);
  expect(getPhoneAddress()).toBe(typed);
  expect(getTrustedOrigins()).not.toContain(ADDRESS);
});

it("asks nothing once the desktop app is gone", async () => {
  const send = vi.fn<() => void>();
  const gone: unknown = Object.assign(Object.create(process), { connected: false, send });
  vi.stubGlobal("process", gone);
  await expect(runTailscale("check")).rejects.toThrow("The desktop app is gone");
  expect(send).not.toHaveBeenCalled();
});

it("does nothing without the desktop app", async () => {
  isDesktopApp.mockReturnValue(false);
  expect(await run("on", ON)).toBeNull();
  expect(getPhoneAddress()).toBeNull();
});
