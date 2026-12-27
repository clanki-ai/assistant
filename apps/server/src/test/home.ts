import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, afterEach, vi } from "vite-plus/test";

/** For tests that change settings. One for the whole file, because the configuration is read once. */
export function setUpTestHome(): { settingsFile: string } {
  const home = mkdtempSync(join(tmpdir(), "clanki-home-"));
  const settingsFile = join(home, "settings.json");
  vi.stubEnv("CLANKI_HOME", home);
  afterEach(() => rmSync(settingsFile, { force: true }));
  afterAll(() => rmSync(home, { recursive: true, force: true }));
  return { settingsFile };
}
