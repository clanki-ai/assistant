import type { App } from "electron";

import { log } from "@clanki/contracts/log";

/**
 * Keeps a copy that a script started off the screen, and ends it when that script is gone, even
 * killed: nobody would notice an invisible app that keeps running. Call it before anything can fail.
 */
export function stayHidden(app: App): void {
  if (process.platform === "darwin") {
    app.setActivationPolicy("accessory");
  }

  // Otherwise Electron shows a dialog.
  const exit = (error: unknown) => {
    log.error(error);
    app.exit(1);
  };
  process.on("uncaughtException", exit);
  process.on("unhandledRejection", exit);

  // A process whose parent ends gets another one. The page can refuse `quit`, but not `exit`, and
  // the server stops by itself.
  const launcher = Number(process.env.CLANKI_DESKTOP_LAUNCHER) || process.ppid;
  setInterval(() => {
    if (process.ppid !== launcher) {
      app.exit(1);
    }
  }, 500);
}
