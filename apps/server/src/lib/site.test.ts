import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, expect, it } from "vite-plus/test";

import { createBuiltSite } from "./site.ts";

const directory = mkdtempSync(join(tmpdir(), "clanki-site-"));
mkdirSync(join(directory, "assets"));
writeFileSync(
  join(directory, "index.html"),
  '<script>theme()</script><script type="importmap">{}</script><script type="module" src="/assets/app.js"></script>',
);
writeFileSync(join(directory, "assets/app.js"), "app()");
writeFileSync(join(directory, "icon.png"), "icon");
afterAll(() => rmSync(directory, { recursive: true }));

const site = createBuiltSite(directory);
const get = (path: string, accept?: string, method = "GET") =>
  site.answer(
    new Request(`http://127.0.0.1:3000${path}`, { method, headers: accept ? { accept } : {} }),
  );
const getCacheControl = async (path: string) => (await get(path)).headers.get("cache-control");
const HTML = "text/html,*/*;q=0.8";

it("finds the scripts inside the page", () => {
  expect(site.inlineScripts).toStrictEqual(["theme()", "{}"]);
});

it.each(["/", "/index.html", "/connect", "/nope"])(
  "answers %s with the page, which the browser must not keep",
  async (path) => {
    const response = await get(path, HTML);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^text\/html/);
    expect(response.headers.get("cache-control")).toBe("no-cache");
  },
);

it("sends files, and no page instead of a missing one", async () => {
  expect(await (await get("/assets/app.js", "*/*")).text()).toBe("app()");
  expect((await get("/assets/old.js", "*/*")).status).toBe(404);
  expect((await get("/assets/old.js", HTML)).status).toBe(404);
  expect((await get("/old.png", "image/png,*/*;q=0.8")).status).toBe(404);
});

it("lets the browser keep only files with a name that changes with their content", async () => {
  expect(await getCacheControl("/assets/app.js")).toBe("max-age=31536000, immutable");
  expect(await getCacheControl("/assets/old.js")).toBeNull();
  expect(await getCacheControl("/icon.png")).toBeNull();
});

it("only reads", async () => {
  expect((await get("/connect", HTML, "POST")).status).toBe(405);
});
