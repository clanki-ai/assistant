import { expect, it } from "vite-plus/test";

import { createErrorPage, wantsPage } from "./error-page.ts";

const visit = (path: string, accept = "text/html,*/*;q=0.8") =>
  wantsPage(new Request(`http://localhost:3000${path}`, { headers: { accept } }));

it("shows a page to people and leaves data requests alone", () => {
  expect(visit("/entities")).toBe(true);
  expect(visit("/entities", "*/*")).toBe(false);
  expect(visit("/api/entities")).toBe(false);
  expect(visit("/%61pi/entities")).toBe(false);
});

it("shows the path of the log as text", async () => {
  const html = await createErrorPage("/home/<b>/server.log").text();
  expect(html).toContain("/home/&#60;b&#62;/server.log");
});
