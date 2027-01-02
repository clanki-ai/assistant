import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { createFingerprintAsync, SourceSkips } from "@expo/fingerprint";

import { readNativePackages, readNativeSettings } from "./native-changes.ts";

const folder = join(import.meta.dirname, "..");

/**
 * Identifies the native code of the development app as the files are now: the same in every worktree,
 * and different when anything in the binary is. Reads packages by content, not only by version.
 */
export async function readNativeFingerprint() {
  const contents = {
    nativePackages: JSON.stringify(
      readNativePackages(readFileSync(join(folder, "../../pnpm-lock.yaml"), "utf8")),
    ),
    nativeSettings: JSON.stringify([
      ...readNativeSettings(readFileSync(join(folder, "package.json"), "utf8")),
    ]),
    buildScript: readFileSync(join(import.meta.dirname, "build-simulator.ts"), "utf8"),
    xcode: execFileSync("xcodebuild", ["-version"], { encoding: "utf8" }),
    sdk: execFileSync("xcodebuild", ["-version", "-sdk", "iphonesimulator"], { encoding: "utf8" }),
  };
  const { hash, sources } = await createFingerprintAsync(folder, {
    platforms: ["ios"],
    silent: true,
    nativeModuleSourceType: "files",
    configPluginSourceType: "files",
    // By default it leaves out the version of the app, which is in the binary.
    sourceSkips: SourceSkips.PackageJsonScriptsAll | SourceSkips.GitIgnore | SourceSkips.EasJson,
    extraSources: Object.entries(contents).map(([id, text]) => ({
      type: "contents",
      id,
      contents: text,
      reasons: [id],
    })),
  });
  // It leaves these out without an error when it cannot list the native packages.
  for (const id of ["expoConfig", "expoAutolinkingConfig:ios", "rncoreAutolinkingConfig:ios"]) {
    if (!sources.some((source) => source.type === "contents" && source.id === id)) {
      throw new Error(`Could not read the native code of the app: ${id} is missing.`);
    }
  }
  return hash;
}
