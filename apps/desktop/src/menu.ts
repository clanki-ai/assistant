import type { MenuItemConstructorOptions } from "electron";

type MenuOptions = {
  isPackaged: boolean;
  /** Not while a development server gives the pages. */
  canConnect: boolean;
  isElsewhere: boolean;
  /** Opens the window to choose a server, which also shows the progress and what fails. */
  onChoose: () => void;
  /** The update that is downloaded. */
  updateVersion: string | null;
  onUpdate: () => void;
};

export function getMenuTemplate({
  isPackaged,
  canConnect,
  isElsewhere,
  onChoose,
  updateVersion,
  onUpdate,
}: MenuOptions): MenuItemConstructorOptions[] {
  return [
    {
      role: process.platform === "darwin" ? "appMenu" : "fileMenu",
      // Electron's own, with the update.
      ...(process.platform === "darwin" && updateVersion !== null
        ? {
            submenu: [
              { role: "about" },
              { label: `Restart to Update to ${updateVersion}`, click: onUpdate },
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          }
        : {}),
    },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        ...(isPackaged ? [] : [{ role: "toggleDevTools" } as const]),
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Connection",
      submenu: [
        { label: "Connect to my Clanki…", enabled: canConnect, click: onChoose },
        { label: "Use this computer…", enabled: canConnect && isElsewhere, click: onChoose },
      ],
    },
    { role: "windowMenu" },
  ];
}
