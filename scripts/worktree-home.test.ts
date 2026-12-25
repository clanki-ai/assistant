import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it, onTestFinished } from "vite-plus/test";

import { addWorktreeHome } from "./worktree-home.ts";

it("gives a worktree its own home once, and never the main checkout", () => {
  const directory = mkdtempSync(join(tmpdir(), "clanki-worktree-"));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  const main = join(directory, "main");
  const worktree = join(directory, "work tree #1");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: directory, stdio: "pipe" });
  git("init", main);
  const identity = ["-c", "user.name=Test", "-c", "user.email=test@local.test"];
  git("-C", main, ...identity, "commit", "--allow-empty", "--no-gpg-sign", "-m", "test");
  git("-C", main, "worktree", "add", "--detach", worktree);

  addWorktreeHome(main);
  expect(existsSync(join(main, ".env"))).toBe(false);

  const file = join(worktree, ".env");
  const line = `CLANKI_HOME="${worktree}/.data/home"\n`;
  addWorktreeHome(worktree);
  expect(readFileSync(file, "utf8")).toBe(line);

  writeFileSync(file, "PORT=4000");
  addWorktreeHome(worktree);
  addWorktreeHome(worktree);
  expect(readFileSync(file, "utf8")).toBe(`PORT=4000\n${line}`);
});
