import type { ExpoConfig } from "expo/config";

/**
 * `CLANKI_RELEASE=1` makes the app that people install. Everything else is a development build, which
 * has its own id and so its own data and keychain.
 */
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
        // Plain HTTP, for a server and Metro on the same computer as the simulator.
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
    ["expo-dev-client", { toolsButton: false, addGeneratedScheme: !isRelease }],
  ],
  experiments: { reactCompiler: true },
};

export default config;
