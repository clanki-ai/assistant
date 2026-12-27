import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { planRelease } from "./native-changes.ts";

/** Says how to release `HEAD`, given the tag of the release before it, if there is one. */
const [tag] = process.argv.slice(2);
const folder = join(import.meta.dirname, "..");

/** Is undefined for a release from before the app. */
function readConfig(commit: string) {
  const options = { cwd: folder, encoding: "utf8" } as const;
  const { status, stdout } = spawnSync("git", ["show", `${commit}:./app.config.ts`], options);
  return status === 0 ? stdout : undefined;
}

const { isBuild, reason } = planRelease(
  readFileSync(join(folder, "app.config.ts"), "utf8"),
  tag ? { tag, config: readConfig(tag) } : undefined,
);
const plan = isBuild
  ? "This release needs a new build, which goes to TestFlight."
  : "This release goes to the installed apps as an update, without a new build.";
process.stdout.write(`${plan} ${reason}\n`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `build=${isBuild}\nsummary=${plan} ${reason}\n`);
}
