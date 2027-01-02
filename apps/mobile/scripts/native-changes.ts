import * as Schema from "effect/Schema";

import { toRuntimeVersion } from "./runtime-version.ts";

/** What of the app is in the binary, at one commit, and the `package.json` with its version. */
export type NativeSources = {
  lockfile: string;
  config: string;
  json: string;
  packageJson: string;
};

const readPackage = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.StructWithRest(Schema.Struct({ version: Schema.optional(Schema.String) }), [
      Schema.Record(Schema.String, Schema.Unknown),
    ]),
  ),
);

/**
 * The packages that can change the native app, as `name@version`, and every patch, which does not
 * change a version. That is everything from Expo and React Native, because their tools generate
 * native code too, and what builds on them and so names one as a peer. The lockfile does not say
 * which packages are only JavaScript, so a few of those count too.
 */
export function readNativePackages(lockfile: string) {
  const packages = lockfile.split("\n\n").flatMap((entry) => {
    const [, id] = /^ {2}'?(.+@[^@]+?)'?:\n {4}resolution:/.exec(entry) ?? [];
    return id &&
      (/^@?(?:expo|react-native)\b/.test(id) || /^ {6}(?:expo|react-native):/m.test(entry))
      ? [id]
      : [];
  });
  const patched = lockfile.match(/(?<=^ {2}'?)@?[^@\s]+@[^(\s]+\(patch_hash=\w+\)/gm) ?? [];
  return [...new Set([...packages, ...patched])];
}

/** Packages keep native settings in `package.json`. The packages themselves are in the lockfile. */
export function readNativeSettings(packageJson: string) {
  const others = new Set(["scripts", "dependencies", "devDependencies"]);
  return new Map(Object.entries(readPackage(packageJson)).filter(([key]) => !others.has(key)));
}

/** Leaves out the version of the app, because every release changes it. */
function listChangedSettings(before: string, after: string) {
  const old = readNativeSettings(before);
  const current = readNativeSettings(after);
  return [...new Set([...old.keys(), ...current.keys()])].filter(
    (key) => key !== "version" && JSON.stringify(old.get(key)) !== JSON.stringify(current.get(key)),
  );
}

/** Is undefined for a commit from before the version was in `package.json`. */
function readRuntimeVersion(packageJson: string) {
  const { version } = readPackage(packageJson);
  return version === undefined ? undefined : toRuntimeVersion(version);
}

function withoutComments(config: string) {
  return config.replaceAll(/^\s*(?:\/\/|\/\*|\*).*\n/gm, "");
}

/**
 * Lists what changed in the binary, and says whether the runtime version changed too. An installed
 * app only takes updates with its own runtime version, so without a new one it would get JavaScript
 * that needs native code it does not have.
 */
export function compareNative(before: NativeSources, after: NativeSources) {
  const old = readNativePackages(before.lockfile);
  const current = readNativePackages(after.lockfile);
  const changes = [
    ...old.filter((id) => !current.includes(id)),
    ...current.filter((id) => !old.includes(id)),
  ];
  if (withoutComments(before.config) !== withoutComments(after.config)) {
    changes.push("app.config.ts");
  }
  if (before.json !== after.json) {
    changes.push("app.json");
  }
  for (const key of listChangedSettings(before.packageJson, after.packageJson)) {
    changes.push(`${key} in package.json`);
  }
  const runtimeVersion = readRuntimeVersion(after.packageJson);
  return { changes, isRaised: runtimeVersion !== readRuntimeVersion(before.packageJson) };
}
