/**
 * An installed app only takes updates with its own runtime version. That is the version without the
 * patch, so a new patch reaches the installed apps, and a new minor or major version needs a build.
 */
export function toRuntimeVersion(version: string) {
  const [, runtimeVersion] = /^(\d+\.\d+)\.\d+$/.exec(version) ?? [];
  if (!runtimeVersion) {
    throw new Error(`The version of the app must look like 1.2.3, not ${version}.`);
  }
  return runtimeVersion;
}
