import { expect, it } from "vite-plus/test";

import { getMenuTemplate } from "./menu.ts";

it("offers developer tools only when run from source", () => {
  // Electron's own View menu has them too.
  const developerTools = /toggleDevTools|viewMenu/i;
  expect(JSON.stringify(getMenuTemplate(true))).not.toMatch(developerTools);
  expect(JSON.stringify(getMenuTemplate(false))).toMatch(developerTools);
});
