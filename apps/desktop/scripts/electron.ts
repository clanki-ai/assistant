import { execFileSync } from "node:child_process";
import { constants, cpSync, existsSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

export const appDirectory = join(import.meta.dirname, "..");

export function getElectronPath(hidden: boolean): string {
  const path = String(createRequire(import.meta.url)("electron"));
  return process.platform === "darwin" ? getNamedCopy(path, hidden) : path;
}

/**
 * macOS takes the name from the bundle before any code runs. The program itself must stay `Electron`,
 * or Electron takes the app for a packaged one.
 *
 * @public Its test imports it in other processes, from code in a string.
 */
export function getNamedCopy(path: string, hidden: boolean): string {
  const bundle = dirname(dirname(dirname(path)));
  const copy = join(dirname(bundle), hidden ? "Clanki-hidden.app" : "Clanki.app");
  if (!existsSync(copy)) {
    // Another run may be making the same copy, so this one gets its name when it is complete.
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
