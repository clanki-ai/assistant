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

const packageJson = (version: string) => JSON.stringify({ name: "app", version });

const before = {
  lockfile: lockfile("58.0.15"),
  config: 'const app = { icon: "a.png" };\n',
  json: "{}",
  packageJson: packageJson("0.2.1"),
};

it.each([
  {
    name: "a native package",
    after: { lockfile: lockfile("58.0.16") },
    changes: ["expo-camera@58.0.15", "expo-camera@58.0.16"],
    isRaised: false,
  },
  {
    name: "a native package with a new minor version",
    after: { lockfile: lockfile("58.0.16"), packageJson: packageJson("0.3.0") },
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
    after: { config: 'const app = { icon: "b.png" };\n' },
    changes: ["app.config.ts"],
    isRaised: false,
  },
  {
    name: "a comment in the native config",
    after: { config: `/** Explains. */\n${before.config}` },
    changes: [],
    isRaised: false,
  },
  {
    name: "a JavaScript package with a new patch version",
    after: { lockfile: lockfile("58.0.15", "2.0.4"), packageJson: packageJson("0.2.2") },
    changes: [],
    isRaised: false,
  },
])("compares the native app after a change to $name", ({ after, changes, isRaised }) => {
  expect(compareNative(before, { ...before, ...after })).toStrictEqual({ changes, isRaised });
});

it.each([
  { name: "the first release", previous: undefined, isBuild: true },
  {
    name: "a release after one without the app",
    previous: { tag: "v1", packageJson: undefined },
    isBuild: true,
  },
  {
    name: "a new minor version",
    previous: { tag: "v1", packageJson: packageJson("0.1.0") },
    isBuild: true,
  },
  {
    name: "a new patch version",
    previous: { tag: "v1", packageJson: packageJson("0.2.0") },
    isBuild: false,
  },
])("builds only when the installed apps cannot take the update: $name", ({ previous, isBuild }) => {
  expect(planRelease(before.packageJson, previous).isBuild).toBe(isBuild);
});
