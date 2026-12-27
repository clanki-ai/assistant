import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { expect, it, onTestFinished, vi } from "vite-plus/test";

import { canOpenBrowser, openBrowser } from "./browser.ts";

const mac = { platform: "darwin", hasTerminal: true, env: {} } as const;
const linux = { ...mac, platform: "linux" } as const;

it.each([
  { where: "a Mac", computer: mac, expected: true },
  { where: "a Linux desktop", computer: { ...linux, env: { DISPLAY: ":0" } }, expected: true },
  { where: "Linux without a display", computer: linux, expected: false },
  {
    where: "a program without a terminal",
    computer: { ...mac, hasTerminal: false },
    expected: false,
  },
  {
    where: "a terminal over SSH",
    computer: { ...mac, env: { SSH_CONNECTION: "192.0.2.1 50000 192.0.2.2 22" } },
    expected: false,
  },
])("opens a browser on $where: $expected", ({ computer, expected }) => {
  expect(canOpenBrowser(computer)).toBe(expected);
});

it("shows the link to no other user of the computer", async () => {
  const folder = mkdtempSync(join(tmpdir(), "clanki-browser-"));
  onTestFinished(() => {
    vi.unstubAllEnvs();
    rmSync(folder, { recursive: true });
  });
  // Instead of the real programs, so that no browser opens.
  const seen = join(folder, "seen");
  for (const name of ["open", "xdg-open"]) {
    const script = `#!/bin/sh\necho "$@" > '${seen}.new' && mv '${seen}.new' '${seen}'\n`;
    writeFileSync(join(folder, name), script, { mode: 0o755 });
  }
  vi.stubEnv("PATH", [folder, process.env.PATH].join(delimiter));

  const link = "http://127.0.0.1:3000/connect#secret";
  openBrowser(link, folder);

  await vi.waitUntil(() => existsSync(seen));
  const file = readFileSync(seen, "utf8").trim();
  expect(file).toBe(join(folder, "open-browser.html"));
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(readFileSync(file, "utf8")).toContain(link);
});
