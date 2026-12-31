import { spawn } from "node:child_process";
import { join } from "node:path";

import { currentVersion, ownVersion } from "./paths.ts";
import { agent } from "./service.ts";

/** Shows on a Mac that Clanki runs. It ends by itself when this process does, or becomes another one. */
export function showMenuBarIcon(): void {
  if (process.platform !== "darwin") {
    return;
  }
  const program = join(import.meta.dirname, "Clanki");
  spawn(program, [ownVersion, join(currentVersion, "clanki"), agent], {
    stdio: ["pipe", "ignore", "inherit"],
    // The server matters more than its icon.
  }).on("error", (error) => console.error(error));
}
