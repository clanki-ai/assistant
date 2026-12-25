import { execFileSync } from "node:child_process";
import { existsSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/** The desktop package, which Electron starts from its `main`. */
export const appDirectory = join(import.meta.dirname, "..");

/** Path of the Electron program. The first call after an install downloads it. */
export function getElectronPath(hidden: boolean): string {
  const path = String(createRequire(import.meta.url)("electron"));
  return hidden && process.platform === "darwin" ? getBackgroundCopy(path) : path;
}

/**
 * macOS puts an app in the Dock before any of its code runs, unless its bundle says otherwise. So
 * hidden runs use a copy that does. It takes no space, because the file system shares the contents.
 */
export function getBackgroundCopy(path: string): string {
  const bundle = dirname(dirname(dirname(path)));
  const copy = join(dirname(bundle), "Background.app");
  if (!existsSync(copy)) {
    // Gets its name when it is complete. Another run may be first, and then its copy is used.
    const draft = `${copy}.${process.pid}`;
    execFileSync("cp", ["-cR", bundle, draft]);
    const info = join(draft, "Contents/Info.plist");
    execFileSync("/usr/bin/plutil", ["-replace", "LSUIElement", "-bool", "true", info]);
    try {
      renameSync(draft, copy);
    } catch (error) {
      rmSync(draft, { recursive: true, force: true });
      if (!existsSync(copy)) {
        throw error;
      }
    }
  }
  return path.replace(bundle, copy);
}
