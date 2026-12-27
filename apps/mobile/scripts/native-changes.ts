/** What of the app is in the binary, at one commit. */
export type NativeSources = { lockfile: string; config: string; json: string };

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

function readRuntimeVersion(config: string) {
  return /^ {2}runtimeVersion: "(.+)",$/m.exec(config)?.[1];
}

/** Leaves out what decides nothing about the binary: comments and the two versions of the app. */
function readNativeConfig(config: string) {
  return config.replaceAll(/^(?:\s*(?:\/\/|\/\*|\*)| {2}(?:version|runtimeVersion): ).*\n/gm, "");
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
  if (readNativeConfig(before.config) !== readNativeConfig(after.config)) {
    changes.push("app.config.ts");
  }
  if (before.json !== after.json) {
    changes.push("app.json");
  }
  const runtimeVersion = readRuntimeVersion(after.config);
  return { changes, isRaised: runtimeVersion !== readRuntimeVersion(before.config) };
}

type Release = { tag: string; config: string | undefined };

/** Says whether a release needs a new build, or reaches the apps that are installed as an update. */
export function planRelease(config: string, previous: Release | undefined) {
  if (!previous) {
    return { isBuild: true, reason: "There is no earlier release." };
  }
  const before = readRuntimeVersion(previous.config ?? "");
  const after = readRuntimeVersion(config);
  if (!before) {
    return { isBuild: true, reason: `The app of ${previous.tag} does not take updates.` };
  }
  return before === after
    ? { isBuild: false, reason: `The runtime version is ${after}, as in ${previous.tag}.` }
    : {
        isBuild: true,
        reason: `The runtime version was ${before} in ${previous.tag}, now ${after}.`,
      };
}
