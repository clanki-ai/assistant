import { spawnSync, type StdioOptions } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import * as Schema from "effect/Schema";

import { SHARED_BUILDS, withBuildLock } from "./shared-builds.ts";

const readUpload = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ url: Schema.String })),
);

type Profile = "development" | "production";

const folder = join(import.meta.dirname, "..");
const SIGN_IN = "Sign in to Expo first: `pnpm --filter @clanki/mobile eas login`.";

function stop(message: string): never {
  process.stderr.write(`\n${message}\n`);
  process.exit(1);
}

export function easFor(variant: "development" | "release") {
  const env = {
    ...process.env,
    CLANKI_RELEASE: variant === "release" ? "1" : "0",
    EXPO_NO_TELEMETRY: "1",
  };

  /** Gives what a command prints. When it fails, stops with the advice and what the command said. */
  function read(command: string, args: string[], advice: string) {
    const options = { cwd: folder, env, encoding: "utf8" } as const;
    const { status, stdout, stderr, error } = spawnSync(command, args, options);
    return status === 0
      ? stdout
      : stop(`${advice}\n\n${command} said: ${error?.message ?? (stderr.trim() || stdout.trim())}`);
  }

  function run(what: string, args: string[], lock?: number) {
    // `inherit`, because EAS asks for the Apple account.
    const stdio: StdioOptions = ["inherit", "inherit", "inherit", lock ?? "ignore"];
    const { status } = spawnSync("pnpm", ["eas", ...args], { cwd: folder, env, stdio });
    if (status !== 0) {
      stop(`${what} failed. See above for the reason.`);
    }
  }

  function requireAccount() {
    read("pnpm", ["--silent", "eas", "whoami"], SIGN_IN);
    const config = read(
      "pnpm",
      ["exec", "expo", "config", "--json"],
      "The app config does not load.",
    );
    if (!config.includes('"projectId"')) {
      stop("The app has no project on expo.dev yet. Run `pnpm --filter @clanki/mobile eas init`.");
    }
  }

  async function build(profile: Profile, file: string) {
    read("xcodebuild", ["-version"], "Install Xcode from the App Store, and open it once.");
    read("fastlane", ["--version"], "Install fastlane: `brew install fastlane`.");
    read("pod", ["--version"], "Install CocoaPods: `brew install cocoapods`.");
    requireAccount();
    const app = join(folder, "build", file);
    mkdirSync(join(folder, "build"), { recursive: true });
    rmSync(app, { force: true });
    const options = ["--platform", "ios", "--profile", profile, "--local", "--output", app];
    await withBuildLock(SHARED_BUILDS, (lock) => run("The build", ["build", ...options], lock));
    return app;
  }

  /** Uploads a finished app to expo.dev, and gives the link to install it from. */
  function upload(app: string) {
    const options = ["--platform", "ios", "--build-path", app, "--json"];
    return readUpload(read("pnpm", ["--silent", "eas", "upload", ...options], "The upload failed."))
      .url;
  }

  return { build, requireAccount, run, upload };
}
