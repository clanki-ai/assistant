import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { App } from "electron";
import { expect, it, onTestFinished, vi } from "vite-plus/test";

import { createLoginStart } from "./login-start.ts";

type Status = ReturnType<App["getLoginItemSettings"]>["status"];

/** `accepted` is what macOS makes of turning it on. */
function createMac(status: Status, accepted: Status) {
  const mac = { status };
  const directory = mkdtempSync(join(tmpdir(), "clanki-login-"));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  const openSystemSettings = vi.fn<() => void>();
  const loginStart = createLoginStart({
    app: {
      getLoginItemSettings: () => ({
        status: mac.status,
        openAtLogin: mac.status === "enabled",
        wasOpenedAtLogin: false,
        executableWillLaunchAtLogin: false,
        launchItems: [],
      }),
      setLoginItemSettings: ({ openAtLogin }) => {
        mac.status = openAtLogin ? accepted : "not-registered";
      },
    },
    file: join(directory, "login-start"),
    openSystemSettings,
  });
  return { mac, loginStart, openSystemSettings };
}

it("is on by itself, until the user turns it off in Clanki", () => {
  const { loginStart } = createMac("not-registered", "enabled");
  loginStart.setUp();
  expect(loginStart.isOn()).toBe(true);
  loginStart.change(false);
  loginStart.setUp();
  expect(loginStart.isOn()).toBe(false);
});

it("stays off when the user removed it in System Settings", () => {
  const { mac, loginStart } = createMac("not-registered", "enabled");
  loginStart.setUp();
  mac.status = "not-registered";
  loginStart.setUp();
  expect(loginStart.isOn()).toBe(false);
});

it("comes back after Clanki ran elsewhere, but only when it was on", () => {
  const { loginStart } = createMac("not-registered", "enabled");
  loginStart.setUp();
  loginStart.suspend();
  expect(loginStart.isOn()).toBe(false);
  loginStart.setUp();
  expect(loginStart.isOn()).toBe(true);
  loginStart.change(false);
  loginStart.suspend();
  loginStart.setUp();
  expect(loginStart.isOn()).toBe(false);
});

it("leads to System Settings when the user forbade it there", () => {
  const { loginStart, openSystemSettings } = createMac("requires-approval", "requires-approval");
  expect(() => loginStart.change(true)).toThrow("Turn on Clanki in System Settings");
  expect(loginStart.isOn()).toBe(false);
  expect(openSystemSettings).toHaveBeenCalledOnce();
});
