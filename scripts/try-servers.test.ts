import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, it, onTestFinished, vi } from "vite-plus/test";

import { getIsolatedEnv } from "./isolated-server.ts";
import {
  createFolder,
  findFolder,
  findProcess,
  getFiles,
  startProcess,
  stopTryServers,
} from "./try-servers.ts";

function createDirectory(): string {
  const directory = mkdtempSync(join(realpathSync(tmpdir()), "clanki-try-test-"));
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

it("stops a server and leaves no process, folder or git worktree", async () => {
  const worktree = createDirectory();
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: worktree, encoding: "utf8", stdio: "pipe" });
  git("init");
  const identity = ["-c", "user.name=Test", "-c", "user.email=test@local.test"];
  git(...identity, "commit", "--allow-empty", "--no-gpg-sign", "-m", "test");
  const folder = createFolder(worktree, "main");
  git("worktree", "add", "--detach", getFiles(folder).checkout);
  const server = startProcess(folder, process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    cwd: getFiles(folder).checkout,
  });
  onTestFinished(() => void server.kill("SIGKILL"));
  expect(findProcess(folder)).toBe(server.pid);

  await expect(stopTryServers(worktree)).resolves.toStrictEqual(["main"]);

  expect(findProcess(folder)).toBeNull();
  expect(existsSync(folder)).toBe(false);
  expect(git("worktree", "list").trim().split("\n")).toHaveLength(1);
  expect(findFolder(worktree, "main")).toBeNull();
});

it("does not take another process that got the pid of the server for the server", () => {
  const folder = createDirectory();
  const child = startProcess(folder, process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    cwd: folder,
  });
  onTestFinished(() => void child.kill("SIGKILL"));
  const file = getFiles(folder).process;
  writeFileSync(file, readFileSync(file, "utf8").replace(/\d{4}$/, "2001"));
  expect(findProcess(folder)).toBeNull();
});

it("ignores the settings of the shell and of .env", () => {
  const checkout = createDirectory();
  writeFileSync(join(checkout, ".env.example"), "PORT=3000\nPUBLIC_URL=\n");
  vi.stubEnv("CLANKI_HOME", "/home/owner/.clanki");
  vi.stubEnv("PUBLIC_URL", "https://owner.example");
  // Blank, because one that is missing would come from `.env`.
  expect(getIsolatedEnv(checkout, "/tmp/try")).toMatchObject({
    CLANKI_HOME: "/tmp/try",
    PORT: "",
    PUBLIC_URL: "",
  });
});
