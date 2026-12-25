import { describe, expect, it } from "vite-plus/test";

import { isServerOf } from "./worktree-server.ts";

const WORKTREE = "/worktrees/fix";
const ELECTRON = "node_modules/.pnpm/electron@45.8.2/node_modules/electron/dist";
const MAC_APP = `${ELECTRON}/Background.app/Contents/MacOS/Electron`;
const isServer = (command: string, directory: string | null = "/tmp") =>
  isServerOf(WORKTREE, command, () => directory);

describe("isServerOf", () => {
  it.each([
    `${WORKTREE}/${MAC_APP} ${WORKTREE}/apps/desktop`,
    `${WORKTREE}/${ELECTRON}/electron --inspect=0 ${WORKTREE}/apps/desktop`,
  ])("finds the desktop app wherever it was started: %s", (command) => {
    expect(isServer(command)).toBe(true);
  });

  it("finds a server that was started in the worktree", () => {
    const command = "/usr/bin/node apps/web/bin/start.mjs";
    expect(isServer(command, WORKTREE)).toBe(true);
    expect(isServer(command, `${WORKTREE}/apps/web`)).toBe(true);
    expect(isServer(command, `${WORKTREE}-2`)).toBe(false);
    expect(isServer(command, null)).toBe(false);
  });

  it.each([
    `/bin/node ${WORKTREE}/node_modules/vite-plus/bin/vp dev apps/web --bypass-lock`,
    `/bin/node --inspect node_modules/portless/dist/cli.js run vp dev apps/web`,
    `/bin/node ${WORKTREE}/apps/desktop/src/server-host.ts ${WORKTREE}/apps/web/node_modules/vite-plus/bin/vp dev`,
  ])("finds a development server: %s", (command) => {
    expect(isServer(command, WORKTREE)).toBe(true);
  });

  it("copes with spaces in the path of the worktree", () => {
    const worktree = "/worktrees/w t";
    const command = `${worktree}/node_modules/.bin/node ${worktree}/apps/web/bin/start.mjs`;
    expect(isServerOf(worktree, command, () => worktree)).toBe(true);
  });

  it.each([
    "node idle.mjs --about bin/start.mjs",
    `sleep 60 ${WORKTREE}/${MAC_APP} ${WORKTREE}/apps/desktop`,
    `grep ${WORKTREE}/${MAC_APP} apps/desktop`,
    `/bin/zsh -c ${WORKTREE}/${MAC_APP} ${WORKTREE}/apps/desktop`,
    `/worktrees/other/${MAC_APP} ${WORKTREE}/apps/desktop`,
    `${WORKTREE}-2/${MAC_APP} ${WORKTREE}/apps/desktop`,
  ])("leaves alone what only mentions the worktree: %s", (command) => {
    expect(isServer(command, WORKTREE)).toBe(false);
  });
});
