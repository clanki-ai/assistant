import { expect, it } from "vite-plus/test";

import { getAppLink, readAppLink } from "./app-link.ts";

it("opens the app of a link", () => {
  expect(readAppLink(getAppLink("my-bills"))).toBe("/open-app/my-bills?fullScreen=true");
});

it.each([
  "clanki://apps/",
  "clanki://apps/../settings",
  "clanki://apps/my-bills/more",
  "clanki://apps/my-bills?source=other",
  "clanki://apps/%2e%2e",
  "clanki://settings/devices",
  "https://apps/my-bills",
])("opens nothing for %s", (link) => {
  expect(readAppLink(link)).toBeNull();
});
