import { expect, it } from "vite-plus/test";

import { getMenuTemplate } from "./menu.ts";

it("offers developer tools only when run from source", () => {
  const options = {
    canConnect: true,
    isElsewhere: false,
    onConnect: () => undefined,
    onReturn: () => undefined,
    updateVersion: null,
    onUpdate: () => undefined,
  };
  // Electron's own View menu has them too.
  const developerTools = /toggleDevTools|viewMenu/i;
  expect(JSON.stringify(getMenuTemplate({ ...options, isPackaged: true }))).not.toMatch(
    developerTools,
  );
  expect(JSON.stringify(getMenuTemplate({ ...options, isPackaged: false }))).toMatch(
    developerTools,
  );
});

it("offers a downloaded update in the menu of the app", () => {
  const options = {
    isPackaged: true,
    canConnect: true,
    isElsewhere: true,
    onConnect: () => undefined,
    onReturn: () => undefined,
    onUpdate: () => undefined,
  };
  const withUpdate = JSON.stringify(getMenuTemplate({ ...options, updateVersion: "1.2.3" }));
  expect(JSON.stringify(getMenuTemplate({ ...options, updateVersion: null }))).not.toMatch(
    /update/i,
  );
  // Only macOS has that menu.
  expect(withUpdate.includes("Restart to Update to 1.2.3")).toBe(process.platform === "darwin");
});
