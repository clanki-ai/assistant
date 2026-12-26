import type { ExpoConfig } from "expo/config";

/** Development has its own id, and so its own data and keychain. */
const isRelease = process.env.CLANKI_RELEASE === "1";

const config: ExpoConfig = {
  name: isRelease ? "Clanki" : "Clanki dev",
  slug: "clanki",
  version: "0.1.0",
  platforms: ["ios"],
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: isRelease ? "ai.clanki.app" : "ai.clanki.app.dev",
    config: { usesNonExemptEncryption: false },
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
        cameraPermission: "Clanki uses the camera to scan the code that connects your phone.",
        microphonePermission: false,
      },
    ],
    "expo-notifications",
    ["expo-dev-client", { toolsButton: false, addGeneratedScheme: !isRelease }],
  ],
  experiments: { reactCompiler: true },
};

export default config;
