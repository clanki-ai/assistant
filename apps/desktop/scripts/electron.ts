import { createRequire } from "node:module";
import { join } from "node:path";

/** The desktop package, which Electron starts from its `main`. */
export const appDirectory = join(import.meta.dirname, "..");

/** Path of the Electron program. The first call after an install downloads it. */
export function getElectronPath(): string {
  return String(createRequire(import.meta.url)("electron"));
}
