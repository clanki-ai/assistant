import { execFileSync } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { readNativeFingerprint } from "./native-fingerprint.ts";
import { provideBuild, withBuildLock } from "./shared-builds.ts";

/** Unlike `expo run:ios`, this opens no window. */
const { values } = parseArgs({ options: { release: { type: "boolean", default: false } } });
const folder = join(import.meta.dirname, "..");
const configuration = values.release ? "Release" : "Debug";
const derivedData = join(folder, "build/xcode");
const app = join(folder, "build", values.release ? "Clanki-release.app" : "Clanki.app");
const shared = join(homedir(), "Library/Caches/clanki-simulator-builds");
Object.assign(process.env, {
  CI: "1",
  EXPO_NO_TELEMETRY: "1",
  LANG: "en_US.UTF-8",
  CLANKI_RELEASE: values.release ? "1" : "0",
});

function build(lock: number) {
  const run = (command: string, args: string[], cwd = folder) =>
    execFileSync(command, args, { cwd, stdio: ["inherit", "inherit", "inherit", lock] });

  run("pnpm", ["exec", "expo", "prebuild", "--platform", "ios", "--no-install", "--clean"]);
  const ios = join(folder, "ios");
  run("pod", ["install"], ios);

  const name = values.release ? "Clanki" : "Clankidev";
  run(
    "xcodebuild",
    [
      "-quiet",
      "-workspace",
      `${name}.xcworkspace`,
      "-scheme",
      name,
      "-configuration",
      configuration,
      "-sdk",
      "iphonesimulator",
      "-destination",
      "generic/platform=iOS Simulator",
      "-derivedDataPath",
      derivedData,
      "ARCHS=arm64",
      "build",
    ],
    ios,
  );

  rmSync(app, { recursive: true, force: true });
  cpSync(join(derivedData, `Build/Products/${configuration}-iphonesimulator/${name}.app`), app, {
    recursive: true,
    verbatimSymlinks: true,
  });
}

if (values.release) {
  // Has the JavaScript of this worktree inside, so no other worktree can use it.
  await withBuildLock(shared, build);
} else {
  await provideBuild({ shared, app, readFingerprint: readNativeFingerprint, build });
}
process.stdout.write(`${app}\n`);
