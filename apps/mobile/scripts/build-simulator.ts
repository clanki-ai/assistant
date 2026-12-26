import { execFileSync } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

/**
 * Builds the app for the iOS Simulator and puts it in `build/`. Opens no window, unlike
 * `expo run:ios`. With `--release` it is like the app that people install, with its JavaScript inside.
 */
const { values } = parseArgs({ options: { release: { type: "boolean", default: false } } });
const folder = join(import.meta.dirname, "..");
const configuration = values.release ? "Release" : "Debug";
const derivedData = join(folder, "build/xcode");
const env = {
  ...process.env,
  CI: "1",
  EXPO_NO_TELEMETRY: "1",
  LANG: "en_US.UTF-8",
  CLANKI_RELEASE: values.release ? "1" : "0",
};

function run(command: string, args: string[], cwd = folder) {
  execFileSync(command, args, { cwd, env, stdio: "inherit" });
}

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

const app = join(folder, "build", values.release ? "Clanki-release.app" : "Clanki.app");
rmSync(app, { recursive: true, force: true });
cpSync(join(derivedData, `Build/Products/${configuration}-iphonesimulator/${name}.app`), app, {
  recursive: true,
  verbatimSymlinks: true,
});
process.stdout.write(`${app}\n`);
