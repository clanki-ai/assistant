import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

/**
 * Builds the app on this Mac and sends it to TestFlight. EAS looks after the signing and the build
 * number, and uploads the finished app to Apple. The README says what to do once before this works.
 */
const folder = join(import.meta.dirname, "..");
const app = join(folder, "build/Clanki.ipa");
const env = { ...process.env, CLANKI_RELEASE: "1", EXPO_NO_TELEMETRY: "1" };

function stop(message: string): never {
  process.stderr.write(`\n${message}\n`);
  process.exit(1);
}

/** Gives what a command prints. When it fails, stops with the advice and what the command said. */
function read(command: string, args: string[], advice: string) {
  const options = { cwd: folder, env, encoding: "utf8" } as const;
  const { status, stdout, stderr, error } = spawnSync(command, args, options);
  return status === 0
    ? stdout
    : stop(`${advice}\n\n${command} said: ${error?.message ?? (stderr.trim() || stdout.trim())}`);
}

function eas(what: string, args: string[]) {
  // `inherit`, because EAS asks for the Apple account.
  const { status } = spawnSync("pnpm", ["eas", ...args], { cwd: folder, env, stdio: "inherit" });
  if (status !== 0) {
    stop(`${what} failed. See above for the reason.`);
  }
}

read("xcodebuild", ["-version"], "Install Xcode from the App Store, and open it once.");
read("fastlane", ["--version"], "Install fastlane: `brew install fastlane`.");
read("pod", ["--version"], "Install CocoaPods: `brew install cocoapods`.");
read(
  "pnpm",
  ["--silent", "eas", "whoami"],
  "Sign in to Expo first: `pnpm --filter @clanki/mobile eas login`.",
);
const config = read("pnpm", ["exec", "expo", "config", "--json"], "The app config does not load.");
if (!config.includes('"projectId"')) {
  stop("The app has no project on expo.dev yet. Run `pnpm --filter @clanki/mobile eas init`.");
}

mkdirSync(join(folder, "build"), { recursive: true });
rmSync(app, { force: true });
const profile = ["--platform", "ios", "--profile", "production"];
eas("The build", ["build", ...profile, "--local", "--output", app]);
eas("Sending the app to TestFlight", ["submit", ...profile, "--path", app]);
process.stdout.write("\nApple now checks the app. It appears in TestFlight in about 15 minutes.\n");
