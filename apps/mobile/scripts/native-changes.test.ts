import { expect, it } from "vite-plus/test";

import { compareNative, planRelease } from "./native-changes.ts";

const lockfile = (camera: string, markdown = "2.0.3", json = "58.0.1") => `lockfileVersion: '9.0'

packages:

  expo-camera@${camera}:
    resolution: {integrity: sha512-a}
    peerDependencies:
      expo: '*'

  expo-json-utils@${json}:
    resolution: {integrity: sha512-d}

  mdast-util-from-markdown@${markdown}:
    resolution: {integrity: sha512-b}

  react-native@0.88.2:
    resolution: {integrity: sha512-c}

snapshots:

  expo-camera@${camera}(expo@58.1.5):
    dependencies:
      expo: 58.1.5
`;

const config = ({ version = "0.1.0", runtimeVersion = "1", icon = "a.png" } = {}) => `const app = {
  version: "${version}",
  runtimeVersion: "${runtimeVersion}",
  icon: "${icon}",
};
`;

const before = { lockfile: lockfile("58.0.15"), config: config(), json: "{}" };

it.each([
  {
    name: "a native package",
    after: { lockfile: lockfile("58.0.16") },
    changes: ["expo-camera@58.0.15", "expo-camera@58.0.16"],
    isRaised: false,
  },
  {
    name: "a native package with a new runtime version",
    after: { lockfile: lockfile("58.0.16"), config: config({ runtimeVersion: "2" }) },
    changes: ["expo-camera@58.0.15", "expo-camera@58.0.16"],
    isRaised: true,
  },
  {
    name: "an inner part of Expo",
    after: { lockfile: lockfile("58.0.15", "2.0.3", "58.0.2") },
    changes: ["expo-json-utils@58.0.1", "expo-json-utils@58.0.2"],
    isRaised: false,
  },
  {
    name: "the native config",
    after: { config: config({ icon: "b.png" }) },
    changes: ["app.config.ts"],
    isRaised: false,
  },
  {
    name: "a comment in the native config",
    after: { config: `/** Explains. */\n${config()}` },
    changes: [],
    isRaised: false,
  },
  {
    name: "a JavaScript package and the version that people see",
    after: { lockfile: lockfile("58.0.15", "2.0.4"), config: config({ version: "0.2.0" }) },
    changes: [],
    isRaised: false,
  },
])("compares the native app after a change to $name", ({ after, changes, isRaised }) => {
  expect(compareNative(before, { ...before, ...after })).toStrictEqual({ changes, isRaised });
});

it.each([
  { name: "the first release", previous: undefined, isBuild: true },
  {
    name: "a release after one without updates",
    previous: { tag: "v1", config: undefined },
    isBuild: true,
  },
  {
    name: "a new runtime version",
    previous: { tag: "v1", config: config({ runtimeVersion: "1" }) },
    isBuild: true,
  },
  {
    name: "the same runtime version",
    previous: { tag: "v1", config: config({ runtimeVersion: "2", version: "0.0.9" }) },
    isBuild: false,
  },
])("builds only when the installed apps cannot take the update: $name", ({ previous, isBuild }) => {
  expect(planRelease(config({ runtimeVersion: "2" }), previous).isBuild).toBe(isBuild);
});
