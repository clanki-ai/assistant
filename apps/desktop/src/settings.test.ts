import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { openDesktopSettings } from "./settings.ts";

let folder: string;
let file: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "clanki-desktop-settings-"));
  file = join(folder, "desktop-settings.json");
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("keeps a choice for the next start, and writes no defaults", () => {
  const settings = openDesktopSettings(file);
  expect(settings.get()).toStrictEqual({ tailscale: { enabled: false } });

  settings.change({ tailscale: { enabled: true } });
  expect(settings.get()).toStrictEqual({ tailscale: { enabled: true } });
  expect(openDesktopSettings(file).get()).toStrictEqual({ tailscale: { enabled: true } });

  settings.change({ tailscale: { enabled: false } });
  expect(JSON.parse(readFileSync(file, "utf8"))).toStrictEqual({});
});

it.each([
  ["{", /not valid JSON/],
  ['{ "tailscael": {} }', /tailscael/],
  ['{ "tailscale": { "enabled": "yes" } }', /tailscale\.enabled/],
])("refuses %s, says why, and does not overwrite it", (content, problem) => {
  const settings = openDesktopSettings(file);
  writeFileSync(file, content);

  expect(() => openDesktopSettings(file)).toThrow(file);
  expect(() => openDesktopSettings(file)).toThrow(problem);
  expect(() => settings.change({ tailscale: { enabled: true } })).toThrow(problem);
  expect(readFileSync(file, "utf8")).toBe(content);
});
