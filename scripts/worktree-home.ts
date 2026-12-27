import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

/** Keeps what runs in a worktree away from the owner's `~/.clanki`, which the main checkout uses. */
export function addWorktreeHome(checkout: string): void {
  const git = (option: string) =>
    execFileSync("git", ["rev-parse", option], { cwd: checkout, encoding: "utf8" });
  if (git("--git-dir") === git("--git-common-dir")) {
    return;
  }

  const file = join(checkout, ".env");
  const content = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (parseEnv(content).CLANKI_HOME) {
    return;
  }
  const separator = content === "" || content.endsWith("\n") ? "" : "\n";
  // Quoted, because a path may contain spaces and `#`.
  appendFileSync(file, `${separator}CLANKI_HOME="${join(checkout, ".data/home")}"\n`);
}
