import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { provideBuild } from "./shared-builds.ts";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "clanki-shared-builds-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Gets the app for a worktree. Its native code is a word, and so is the app that it builds. */
async function getApp(worktree: string, native: string, build?: (app: string) => void) {
  const app = join(root, worktree, "Clanki.app");
  let hasBuilt = false;
  await provideBuild({
    shared: join(root, "shared"),
    app,
    readFingerprint: () => Promise.resolve(native),
    build: () => {
      hasBuilt = true;
      mkdirSync(app, { recursive: true });
      writeFileSync(join(app, "binary"), native);
      build?.(app);
    },
  });
  return { hasBuilt, binary: readFileSync(join(app, "binary"), "utf8") };
}

// The lock is a tool of macOS, like the native build itself.
describe.runIf(process.platform === "darwin")("provideBuild", () => {
  it("reuses the app of another worktree only when the native code is the same", async () => {
    await getApp("one", "camera");
    expect(await getApp("two", "camera")).toStrictEqual({ hasBuilt: false, binary: "camera" });
    expect(await getApp("two", "maps")).toStrictEqual({ hasBuilt: true, binary: "maps" });
  });

  it("builds once when two worktrees ask at the same time", async () => {
    const apps = await Promise.all([getApp("one", "camera"), getApp("two", "camera")]);
    expect(apps.filter(({ hasBuilt }) => hasBuilt)).toHaveLength(1);
    expect(apps.map(({ binary }) => binary)).toStrictEqual(["camera", "camera"]);
  });

  it("does not share the app of a failed build", async () => {
    const failed = getApp("one", "camera", () => {
      throw new Error("Xcode failed");
    });
    await expect(failed).rejects.toThrow("Xcode failed");
    expect(await getApp("two", "camera")).toMatchObject({ hasBuilt: true });
  });

  it("does not share an app when the native code changed during the build", async () => {
    let native = "camera";
    await provideBuild({
      shared: join(root, "shared"),
      app: join(root, "one"),
      readFingerprint: () => Promise.resolve(native),
      build: () => {
        mkdirSync(join(root, "one"));
        native = "maps";
      },
    });
    expect(await getApp("two", "camera")).toMatchObject({ hasBuilt: true });
    expect(await getApp("two", "maps")).toMatchObject({ hasBuilt: true });
  });

  it("builds after another build was killed", async () => {
    const script = `
      import { withBuildLock } from ${JSON.stringify(join(import.meta.dirname, "shared-builds.ts"))};
      await withBuildLock(${JSON.stringify(join(root, "shared"))}, async () => {
        process.stdout.write("building");
        await new Promise((resolve) => setTimeout(resolve, 60_000));
      });`;
    const killed = spawn(process.execPath, ["--input-type=module", "-e", script]);
    await once(killed.stdout, "data");
    const next = getApp("two", "camera");
    killed.kill("SIGKILL");
    expect(await next).toMatchObject({ hasBuilt: true });
  });

  it("keeps the five builds that were used last", async () => {
    for (const native of ["1", "2", "3", "4", "5"]) {
      await getApp("one", native);
    }
    await getApp("one", "1");
    await getApp("one", "6");
    const kept = ["1", "2", "3", "4", "5", "6"].filter((native) =>
      existsSync(join(root, "shared", `${native}.app`)),
    );
    expect(kept).toStrictEqual(["1", "3", "4", "5", "6"]);
  });
});
