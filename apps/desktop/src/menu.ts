import type { MenuItemConstructorOptions } from "electron";

/** Developer tools are only for the app that runs from source. */
export function getMenuTemplate(isPackaged: boolean): MenuItemConstructorOptions[] {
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
    { role: "windowMenu" },
  ];
}
