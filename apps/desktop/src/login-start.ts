import { existsSync, rmSync, writeFileSync } from "node:fs";

import type { App } from "electron";

import { log } from "@clanki/contracts/log";

type LoginStartOptions = {
  app: Pick<App, "getLoginItemSettings" | "setLoginItemSettings">;
  /** Exists once Clanki or the user made the choice. From then on, only what macOS has counts. */
  file: string;
  openSystemSettings: () => void;
};

/** Starts Clanki when the user logs in. macOS keeps this, and the user can also change it there. */
export function createLoginStart({ app, file, openSystemSettings }: LoginStartOptions) {
  const getStatus = () => app.getLoginItemSettings().status;
  const isOn = () => getStatus() === "enabled";
  /** Tells whether macOS did it, which Electron does not. */
  const set = (wanted: boolean): boolean => {
    if (wanted !== isOn()) {
      app.setLoginItemSettings({ openAtLogin: wanted });
    }
    return wanted === isOn();
  };
  const remember = () => writeFileSync(file, "", { mode: 0o600 });

  return {
    isOn,
    /** Turns it on, once: whoever turns it off, here or in System Settings, wants it off. */
    setUp: (): void => {
      if (existsSync(file)) {
        return;
      }
      if (set(true)) {
        remember();
      } else {
        log.warn(`macOS does not start Clanki at login: ${getStatus()}`);
      }
    },
    /** For when this app no longer runs the server. `setUp()` turns it on again if it was on. */
    suspend: (): void => {
      if (isOn() && set(false)) {
        rmSync(file, { force: true });
      }
    },
    /** By the user. */
    change: (wanted: boolean): void => {
      if (set(wanted)) {
        remember();
        return;
      }
      // Once the user forbade it there, only they can allow it again.
      if (getStatus() === "requires-approval") {
        openSystemSettings();
        throw new Error("Turn on Clanki in System Settings, under Login Items.");
      }
      throw new Error("Change it in System Settings, under Login Items.");
    },
  };
}
