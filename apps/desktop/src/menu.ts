import type { MenuItemConstructorOptions } from "electron";

type MenuOptions = {
  isPackaged: boolean;
  /** Not while a development server gives the pages. */
  canConnect: boolean;
  isElsewhere: boolean;
  onConnect: () => void;
  onReturn: () => void;
};

export function getMenuTemplate({
  isPackaged,
  canConnect,
  isElsewhere,
  onConnect,
  onReturn,
}: MenuOptions): MenuItemConstructorOptions[] {
  return [
    { role: process.platform === "darwin" ? "appMenu" : "fileMenu" },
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
      label: "Server",
      submenu: [
        { label: "Connect to a server…", enabled: canConnect, click: onConnect },
        { label: "Use this computer", enabled: canConnect && isElsewhere, click: onReturn },
      ],
    },
    { role: "windowMenu" },
  ];
}
