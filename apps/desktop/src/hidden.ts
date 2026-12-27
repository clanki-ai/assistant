import type { App } from "electron";

import { log } from "@clanki/contracts/log";

export function stayHidden(app: App): void {
  if (process.platform === "darwin") {
    app.setActivationPolicy("accessory");
  }

  // The keychain is the owner's, and can ask for a password on the screen.
  app.commandLine.appendSwitch("use-mock-keychain");

  // Otherwise Electron shows a dialog.
  const exit = (error: unknown) => {
    log.error(error);
    app.exit(1);
  };
  process.on("uncaughtException", exit);
  process.on("unhandledRejection", exit);

  // Nobody would notice a hidden app that outlives its launcher. The page can refuse `quit`, but not `exit`.
  const launcher = Number(process.env.CLANKI_DESKTOP_LAUNCHER) || process.ppid;
  setInterval(() => {
    if (process.ppid !== launcher) {
      app.exit(1);
    }
  }, 500);
}
