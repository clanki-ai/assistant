import { expect, it } from "vite-plus/test";

import { compareNative } from "./native-changes.ts";

type Versions = {
  camera?: string;
  configPlugins?: string;
  jsonUtils?: string;
  markdown?: string;
  patch?: string;
  sentry?: string;
  typescript?: string;
};

const lockfile = ({
  camera = "58.0.15",
  configPlugins = "58.0.15",
  jsonUtils = "58.0.1",
  markdown = "2.0.3",
  patch = "aaa",
  sentry = "9.1.0",
  typescript = "7.1.2",
}: Versions = {}) => `lockfileVersion: '9.0'

packages:

  '@expo/config-plugins@${configPlugins}':
    resolution: {integrity: sha512-e}

  '@sentry/react-native@${sentry}':
    resolution: {integrity: sha512-g}
    peerDependencies:
      react-native: '*'

  expo-camera@${camera}:
    resolution: {integrity: sha512-a}
    peerDependencies:
      expo: '*'

  expo-json-utils@${jsonUtils}:
    resolution: {integrity: sha512-d}

  expo-sharing@58.0.25:
    resolution: {integrity: sha512-f}
    peerDependencies:
      expo: '*'

  mdast-util-from-markdown@${markdown}:
    resolution: {integrity: sha512-b}

  react-native@0.88.2:
    resolution: {integrity: sha512-c}

snapshots:

  '@expo/config-plugins@${configPlugins}(typescript@${typescript})':
    dependencies:
      typescript: ${typescript}

  expo-camera@${camera}(expo@58.1.5):
    dependencies:
      expo: 58.1.5

  expo-sharing@58.0.25(patch_hash=${patch})(expo@58.1.5):
    dependencies:
      expo: 58.1.5
`;

const packageJson = (version: string, others = {}) =>
  JSON.stringify({ name: "app", version, ...others });

const before = {
  lockfile: lockfile(),
  config: 'const app = { icon: "a.png" };\n',
  json: "{}",
  packageJson: packageJson("0.2.1", { reanimated: { staticFeatureFlags: { A: true } } }),
};

it.each([
  {
    name: "a native package",
    after: { lockfile: lockfile({ camera: "58.0.16" }) },
    changes: ["expo-camera@58.0.15", "expo-camera@58.0.16"],
    isRaised: false,
  },
  {
    name: "a native package with a new minor version",
    after: {
      lockfile: lockfile({ camera: "58.0.16" }),
      packageJson: before.packageJson.replace("0.2.1", "0.3.0"),
    },
    changes: ["expo-camera@58.0.15", "expo-camera@58.0.16"],
    isRaised: true,
  },
  {
    name: "an inner part of Expo",
    after: { lockfile: lockfile({ jsonUtils: "58.0.2" }) },
    changes: ["expo-json-utils@58.0.1", "expo-json-utils@58.0.2"],
    isRaised: false,
  },
  {
    name: "a package that only its peer shows to be native",
    after: { lockfile: lockfile({ sentry: "9.2.0" }) },
    changes: ["@sentry/react-native@9.1.0", "@sentry/react-native@9.2.0"],
    isRaised: false,
  },
  {
    name: "a tool that generates native code",
    after: { lockfile: lockfile({ configPlugins: "58.0.16" }) },
    changes: ["@expo/config-plugins@58.0.15", "@expo/config-plugins@58.0.16"],
    isRaised: false,
  },
  {
    name: "a patch",
    after: { lockfile: lockfile({ patch: "bbb" }) },
    changes: ["expo-sharing@58.0.25(patch_hash=aaa)", "expo-sharing@58.0.25(patch_hash=bbb)"],
    isRaised: false,
  },
  {
    name: "a peer of a native package",
    after: { lockfile: lockfile({ typescript: "7.1.3" }) },
    changes: [],
    isRaised: false,
  },
  {
    name: "the native settings in package.json",
    after: {
      packageJson: packageJson("0.2.1", {
        reanimated: { staticFeatureFlags: { A: false } },
        expo: { autolinking: { exclude: ["expo-camera"] } },
      }),
    },
    changes: ["reanimated in package.json", "expo in package.json"],
    isRaised: false,
  },
  {
    name: "the scripts, dependencies and patch version in package.json",
    after: {
      packageJson: before.packageJson
        .replace("0.2.1", "0.2.2")
        .replace("{", '{"scripts":{"start":"expo start"},"dependencies":{"effect":"4.2.2"},'),
    },
    changes: [],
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
    name: "a JavaScript package",
    after: { lockfile: lockfile({ markdown: "2.0.4" }) },
    changes: [],
    isRaised: false,
  },
])("compares the native app after a change to $name", ({ after, changes, isRaised }) => {
  expect(compareNative(before, { ...before, ...after })).toStrictEqual({ changes, isRaised });
});
