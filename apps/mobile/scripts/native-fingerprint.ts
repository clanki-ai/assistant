import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { createFingerprintAsync, SourceSkips } from "@expo/fingerprint";
import * as Schema from "effect/Schema";

const folder = join(import.meta.dirname, "..");
const readPackage = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);

/**
 * The versions of everything from Expo and React Native, because their tools generate native code
 * too, and every patch, which does not change a version.
 */
export function readNativeTools(lockfile: string) {
  return (lockfile.match(/^ {2}'?@?(?:expo|react-native)\b.*|.*patch_hash=.*/gm) ?? []).join("\n");
}

/** Packages keep native settings here. The packages themselves count through their files. */
export function readNativeSettings(packageJson: string) {
  const others = new Set(["scripts", "dependencies", "devDependencies"]);
  const settings = Object.entries(readPackage(packageJson)).filter(([key]) => !others.has(key));
  return JSON.stringify(settings);
}

/**
 * Identifies the native code of the development app as the files are now: the same in every worktree,
 * and different when anything in the binary is. Reads packages by content, not only by version.
 */
export async function readNativeFingerprint() {
  const contents = {
    nativeTools: readNativeTools(readFileSync(join(folder, "../../pnpm-lock.yaml"), "utf8")),
    nativeSettings: readNativeSettings(readFileSync(join(folder, "package.json"), "utf8")),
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
