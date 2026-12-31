/**
 * Builds the installer of the desktop app in `dist/desktop`: a `.dmg`, and a `.zip` for updates.
 * With `--signed` it signs with the Developer ID in the keychain or in `CSC_LINK`, and has Apple
 * notarize it with `APPLE_API_KEY`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER`. Nothing here publishes:
 * `.github/workflows/desktop-release.yml` adds the files to a release.
 */
import { appendFileSync, cpSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { buildServer, bundle, readVersion, writeManifest } from "@clanki/bundle";
import { Arch, build as buildInstaller, Platform } from "electron-builder";

const desktop = dirname(import.meta.dirname);
const repository = join(desktop, "../..");
const output = join(repository, "dist/desktop");
const app = join(output, "app");
const server = join(output, "server");
const installer = join(output, "installer");

const signed = process.argv.includes("--signed");
/** Only the app, which takes a fraction of the time. */
const appOnly = process.argv.includes("--dir");
/** A release passes its tag on. */
const version = process.env.CLANKI_VERSION?.replace(/^v/, "") ?? "0.0.0";

/** For the virtual machine of `packages/vm`. The app looks at the version of Darwin before it updates. */
const OLDEST_MACOS = { version: "14.0", darwin: "23.0.0" };

const TRAY_ICONS = ["trayTemplate.png", "trayTemplate@2x.png"];

async function buildApp() {
  await bundle(desktop, { main: "src/main.ts" }, app, ["electron"]);
  for (const icon of TRAY_ICONS) {
    cpSync(join(desktop, "assets", icon), join(app, icon));
  }
  writeManifest(app, {
    name: "clanki",
    productName: "Clanki",
    version,
    type: "module",
    main: "main.mjs",
  });
}

rmSync(output, { recursive: true, force: true });
// The server outside the archive of the app, because a process of its own runs it and loads binaries.
await Promise.all([buildServer(server), buildApp()]);

const require = createRequire(import.meta.url);
// The path of its program. The first use of the package downloads it.
const electronApp = dirname(dirname(dirname(String(require("electron")))));
await buildInstaller({
  targets: Platform.MAC.createTarget(appOnly ? ["dir"] : ["dmg", "zip"], Arch.arm64),
  publish: "never",
  // Not this package, of which it would add the dependencies to the app.
  projectDir: app,
  config: {
    appId: "ai.clanki.desktop",
    productName: "Clanki",
    directories: { output: installer },
    electronVersion: readVersion(dirname(require.resolve("electron/package.json"))),
    electronDist: dirname(electronApp),
    files: ["main.mjs", "package.json", ...TRAY_ICONS],
    // Not as `extraResources`, which leave `node_modules` out. Before signing, which covers its binaries.
    afterPack: ({ appOutDir }) => {
      const resources = join(appOutDir, "Clanki.app/Contents/Resources");
      cpSync(server, join(resources, "server"), { recursive: true, verbatimSymlinks: true });
      // The app that Electron shows without one of its own.
      rmSync(join(resources, "default_app.asar"));
      // The notices of Chromium and the rest of Electron, which the settings point to.
      cpSync(
        join(dirname(electronApp), "LICENSES.chromium.html"),
        join(resources, "LICENSES.chromium.html"),
      );
    },
    protocols: [{ name: "Clanki", schemes: ["clanki"] }],
    // `runAsNode` stays on: the app starts its server by running itself as Node.
    electronFuses: {
      enableNodeCliInspectArguments: false,
      // Nothing signs an unsigned build after the change, which voids the signature it had.
      resetAdHocDarwinSignature: !signed,
    },
    forceCodeSigning: signed,
    mac: {
      category: "public.app-category.productivity",
      minimumSystemVersion: OLDEST_MACOS.version,
      icon: join(desktop, "assets/icon.png"),
      notarize: signed,
      ...(signed ? {} : { identity: null }),
    },
    // Where the app looks for updates. This also writes `latest-mac.yml`, which a release needs.
    publish: { provider: "github", owner: "clanki-ai", repo: "assistant" },
  },
});
if (!appOnly) {
  appendFileSync(
    join(installer, "latest-mac.yml"),
    `minimumSystemVersion: ${OLDEST_MACOS.darwin}\n`,
  );
}
