import { expect, it } from "vite-plus/test";

import { readNativeSettings, readNativeTools } from "./native-fingerprint.ts";

const lockfile = (codegen: string, markdown: string, patch = "") => `packages:

  '@react-native/codegen@${codegen}':
    resolution: {integrity: sha512-a}

  mdast-util-from-markdown@${markdown}:
    resolution: {integrity: sha512-b}

snapshots:

  xcode@3.0.1${patch}:
    dependencies:
      uuid: 7.0.3
`;

it.each([
  { name: "a tool of React Native", after: lockfile("0.88.3", "2.0.3"), isSame: false },
  { name: "a patch", after: lockfile("0.88.2", "2.0.3", "(patch_hash=abc)"), isSame: false },
  { name: "a JavaScript package", after: lockfile("0.88.2", "2.0.4"), isSame: true },
])("sees in the lockfile whether $name changes the native app", ({ after, isSame }) => {
  expect(readNativeTools(after) === readNativeTools(lockfile("0.88.2", "2.0.3"))).toBe(isSame);
});

it.each([
  { name: "a script", after: { scripts: { start: "expo start" } }, isSame: true },
  { name: "a dependency", after: { dependencies: { effect: "4.2.2" } }, isSame: true },
  { name: "a native setting", after: { reanimated: { staticFeatureFlags: {} } }, isSame: false },
])("sees in package.json whether $name changes the native app", ({ after, isSame }) => {
  const before = { version: "0.4.0" };
  const isEqual =
    readNativeSettings(JSON.stringify({ ...before, ...after })) ===
    readNativeSettings(JSON.stringify(before));
  expect(isEqual).toBe(isSame);
});
