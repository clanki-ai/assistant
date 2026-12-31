import { join } from "node:path";

import { Menu, Tray } from "electron";

type TrayOptions = {
  version: string;
  onOpen: () => void;
  onUpdate: () => void;
  onStop: () => void;
};

export type ServerTray = ReturnType<typeof createTray>;

/** Shows in the menu bar that Clanki runs, also when it has no window. */
export function createTray({ version, onOpen, onUpdate, onStop }: TrayOptions) {
  const tray = new Tray(join(import.meta.dirname, "trayTemplate.png"));
  tray.setToolTip("Clanki is running");
  return {
    showMenu: (updateVersion: string | null): void => {
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: `Clanki ${version} is running`, enabled: false },
          { type: "separator" },
          { label: "Open Clanki", click: onOpen },
          ...(updateVersion === null
            ? []
            : [{ label: `Restart to Update to ${updateVersion}`, click: onUpdate }]),
          { type: "separator" },
          { label: "Stop Clanki", click: onStop },
        ]),
      );
    },
    destroy: () => tray.destroy(),
  };
}
