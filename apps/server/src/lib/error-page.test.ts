import { expect, it } from "vite-plus/test";

import { wantsPage } from "./error-page.ts";

const visit = (path: string, accept = "text/html,*/*;q=0.8") =>
  wantsPage(new Request(`http://localhost:3000${path}`, { headers: { accept } }));

it("shows a page to people and leaves data requests alone", () => {
  expect(visit("/entities")).toBe(true);
  expect(visit("/entities", "*/*")).toBe(false);
  expect(visit("/api/entities")).toBe(false);
  expect(visit("/%61pi/entities")).toBe(false);
});
