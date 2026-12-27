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
  Schema.fromJsonString(Schema.Struct({ version: Schema.optional(Schema.String) })),
);

/**
 * The packages with native code, as `name@version`. These build on React Native or Expo, and so
 * name one of them as a peer, except for the inner parts of Expo. The lockfile does not say which
 * packages are only JavaScript, so a few of those count too.
 */
function readNativePackages(lockfile: string) {
  return lockfile.split("\n\n").flatMap((entry) => {
    const [, id] = /^ {2}'?(.+@[^@]+?)'?:\n {4}resolution:/.exec(entry) ?? [];
    return id && (/^(?:react-native@|expo-)/.test(id) || /^ {6}(?:expo|react-native):/m.test(entry))
      ? [id]
      : [];
  });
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
  const runtimeVersion = readRuntimeVersion(after.packageJson);
  return { changes, isRaised: runtimeVersion !== readRuntimeVersion(before.packageJson) };
}
