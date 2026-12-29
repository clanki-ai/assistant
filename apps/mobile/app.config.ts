import type { ConfigContext, ExpoConfig } from "expo/config";
import { type ConfigPlugin, withDangerousMod, withInfoPlist } from "expo/config-plugins";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import appJson from "./app.json" with { type: "json" };
import packageJson from "./package.json" with { type: "json" };
import { toRuntimeVersion } from "./scripts/runtime-version.ts";

/** Development has its own id, and so its own data and keychain. */
const isRelease = process.env.CLANKI_RELEASE === "1";

const bundleIdentifier = isRelease ? "ai.clanki.app" : "ai.clanki.app.dev";

const CAMERA_PERMISSION =
  "Clanki uses the camera to scan the code that connects your phone, and to take photos for a message.";

/** A place in a widget. The phone app fills in the apps of the owner. */
const appParameter = (title: string) => ({
  title,
  type: "enum" as const,
  dynamic: true,
  values: [{ name: "Automatic", value: "Automatic" }],
  // iOS shows this as it is until the owner chooses.
  default: "Automatic",
});

/**
 * The development client asks for the local network, and means to take that out of a release build
 * itself, but does not.
 */
const withoutLocalNetwork: ConfigPlugin = (config) =>
  withInfoPlist(config, (mod) => {
    delete mod.modResults.NSBonjourServices;
    delete mod.modResults.NSLocalNetworkUsageDescription;
    return mod;
  });

const name = isRelease ? "Clanki" : "Clanki dev";

/**
 * `expo-sharing` names its extension after itself, which the share sheet shows. It also opens the app
 * by `scheme`, which the development app has too, and not by the one that Expo makes of the id.
 */
const withShareExtensionOfApp: ConfigPlugin = (config) =>
  withDangerousMod(config, [
    "ios",
    (mod) => {
      const file = join(mod.modRequest.platformProjectRoot, "expo-sharing-extension/Info.plist");
      let text = readFileSync(file, "utf8");
      for (const [key, value] of [
        ["CFBundleDisplayName", name],
        ["MainTargetUrlScheme", bundleIdentifier],
      ] as const) {
        const pattern = new RegExp(`(<key>${key}</key>\\s*<string>)[^<]*`);
        if (!pattern.test(text)) {
          throw new Error(`The share extension has no ${key}.`);
        }
        text = text.replace(pattern, `$1${value}`);
      }
      writeFileSync(file, text);
      return mod;
    },
  ]);

const app: ExpoConfig = {
  name,
  slug: "clanki",
  version: packageJson.version,
  runtimeVersion: toRuntimeVersion(packageJson.version),
  updates: { url: `https://u.expo.dev/${appJson.expo.extra.eas.projectId}` },
  platforms: ["ios"],
  scheme: "clanki",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier,
    config: { usesNonExemptEncryption: false },
    // For `MCP_RETURN_URL`. The account service names these apps in return.
    associatedDomains: ["webcredentials:account.clanki.ai"],
    infoPlist: {
      NSAppTransportSecurity: {
        NSAllowsArbitraryLoads: false,
        // Plain HTTP to this computer, never in the app that people install.
        NSAllowsLocalNetworking: !isRelease,
      },
    },
  },
  plugins: [
    "expo-router",
    ["expo-secure-store", { faceIDPermission: false }],
    [
      "expo-camera",
      {
        cameraPermission: CAMERA_PERMISSION,
        microphonePermission: false,
      },
    ],
    [
      "expo-image-picker",
      {
        photosPermission: "Clanki uses the photos that you choose to add them to a message.",
        cameraPermission: CAMERA_PERMISSION,
        microphonePermission: false,
      },
    ],
    [
      "expo-local-authentication",
      { faceIDPermission: "Clanki uses Face ID before you give another device access." },
    ],
    "expo-notifications",
    [
      "expo-widgets",
      {
        bundleIdentifier: `${bundleIdentifier}.widgets`,
        groupIdentifier: `group.${bundleIdentifier}`,
        widgets: [
          {
            name: "AppsWidget",
            displayName: "Apps",
            description: "Opens your apps. The small one shows the first four.",
            ios: {
              supportedFamilies: ["systemSmall", "systemMedium"],
              // It has its own, because icons with a name need the room.
              contentMarginsDisabled: true,
              configuration: {
                title: "Apps",
                description: "Choose the apps that it opens.",
                parameters: {
                  showNames: { title: "Show names", type: "boolean", default: true },
                  app1: appParameter("App 1"),
                  app2: appParameter("App 2"),
                  app3: appParameter("App 3"),
                  app4: appParameter("App 4"),
                  app5: appParameter("App 5"),
                  app6: appParameter("App 6"),
                  app7: appParameter("App 7"),
                  app8: appParameter("App 8"),
                },
              },
            },
          },
        ],
      },
    ],
    [
      "expo-sharing",
      {
        ios: {
          enabled: true,
          extensionBundleIdentifier: `${bundleIdentifier}.share`,
          appGroupId: `group.${bundleIdentifier}`,
          activationRule: {
            supportsText: true,
            supportsWebUrlWithMaxCount: 1,
            supportsImageWithMaxCount: 5,
          },
        },
      },
    ],
    ["expo-dev-client", { toolsButton: false, addGeneratedScheme: !isRelease }],
  ],
  experiments: { reactCompiler: true },
};

/** `app.json` holds what `eas init` writes: which project on expo.dev this is. */
export default function getConfig({ config }: ConfigContext): ExpoConfig {
  const merged = withShareExtensionOfApp({ ...config, ...app });
  return isRelease ? withoutLocalNetwork(merged) : merged;
}
