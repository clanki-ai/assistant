import { expect, it } from "vite-plus/test";

import { getMenuTemplate } from "./menu.ts";

it("offers developer tools only when run from source", () => {
  const options = {
    canConnect: true,
    isElsewhere: false,
    onConnect: () => undefined,
    onReturn: () => undefined,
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
