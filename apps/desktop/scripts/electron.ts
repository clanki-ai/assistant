import { execFileSync } from "node:child_process";
import { constants, cpSync, existsSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/** The desktop package, which Electron starts from its `main`. */
export const appDirectory = join(import.meta.dirname, "..");

/** Path of the Electron program. The first call after an install downloads it. */
export function getElectronPath(hidden: boolean): string {
  const path = String(createRequire(import.meta.url)("electron"));
  return process.platform === "darwin" ? getNamedCopy(path, hidden) : path;
}

/**
 * macOS takes the name of an app from its bundle, and puts it in the Dock before any of its code
 * runs, unless the bundle says otherwise. So the app runs from a copy with our name, and hidden runs
 * from a second one. They take no space, because the file system shares the contents. The program
 * itself must stay `Electron`, or Electron takes the app for a packaged one.
 *
 * @public Its test imports it in other processes, from code in a string.
 */
export function getNamedCopy(path: string, hidden: boolean): string {
  const bundle = dirname(dirname(dirname(path)));
  const copy = join(dirname(bundle), hidden ? "Clanki-hidden.app" : "Clanki.app");
  if (!existsSync(copy)) {
    // Gets its name when it is complete. Another run may be first, and then its copy is used.
    const draft = `${copy}.${process.pid}`;
    cpSync(bundle, draft, {
      recursive: true,
      verbatimSymlinks: true,
      mode: constants.COPYFILE_FICLONE,
    });
    const set = (key: string, type: string, value: string) =>
      execFileSync("/usr/bin/plutil", [
        "-replace",
        key,
        type,
        value,
        join(draft, "Contents/Info.plist"),
      ]);
    set("CFBundleName", "-string", "Clanki");
    set("CFBundleDisplayName", "-string", "Clanki");
    set("LSUIElement", "-bool", String(hidden));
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
