/**
 * Builds the installer of the desktop app in `dist/desktop`: a `.dmg`, and a `.zip` for updates.
 * With `--signed` it signs with the Developer ID in the keychain or in `CSC_LINK`, and has Apple
 * notarize it with `APPLE_API_KEY`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER`. Nothing here publishes:
 * `.github/workflows/desktop-release.yml` adds the files to a release.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { Arch, build as buildInstaller, Platform } from "electron-builder";
import { build } from "vite-plus/pack";

const desktop = dirname(import.meta.dirname);
const repository = join(desktop, "../..");
const output = join(repository, "dist/desktop");
const app = join(output, "app");
const server = join(output, "server");

const signed = process.argv.includes("--signed");
/** Only the app, which takes a fraction of the time. */
const appOnly = process.argv.includes("--dir");
/** A release passes its tag on. */
const version = process.env.CLANKI_VERSION?.replace(/^v/, "") ?? "0.0.0";

/** They find their binaries on disk. Each with the package that uses it. */
const NOT_BUNDLED = { "@libsql/client": "packages/db", "@cursor/sdk": "packages/providers" };

function readVersion(folder: string): string {
  const file = join(folder, "package.json");
  const manifest: unknown = JSON.parse(readFileSync(file, "utf8"));
  assert.ok(typeof manifest === "object" && manifest && "version" in manifest, file);
  assert.ok(typeof manifest.version === "string", file);
  return manifest.version;
}

function writeManifest(folder: string, manifest: Record<string, unknown>): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

async function run(command: string, args: string[], cwd: string, env = process.env) {
  const child = spawn(command, args, { cwd, env, stdio: "inherit" });
  await once(child, "close");
  assert.equal(child.exitCode, 0, `\`${command} ${args.join(" ")}\` failed.`);
}

function bundle(cwd: string, entry: string, outDir: string, neverBundle: string[]) {
  return build({
    config: false,
    cwd,
    entry,
    outDir,
    deps: { neverBundle, alwaysBundle: /./, onlyBundle: false, onlyImport: neverBundle },
    dts: false,
    sourcemap: false,
    logLevel: "warn",
  });
}

/** Outside the archive of the app, because a process of its own runs it and loads binaries. */
async function buildServer() {
  const dist = join(server, "dist");
  await Promise.all([
    bundle(join(repository, "apps/server"), "bin/desktop.ts", dist, Object.keys(NOT_BUNDLED)),
    bundle(desktop, "src/server-host.ts", dist, []),
    // `@clanki/db/entity-queries` looks for it next to the bundle.
    bundle(join(repository, "packages/db"), "src/entity-query-process.ts", dist, []),
    run(
      "pnpm",
      ["--filter", "@clanki/web", "exec", "vp", "build", "--outDir", join(server, "web")],
      repository,
      // Blank settings win over the ones in `.env`: users must not report to whoever built this.
      { ...process.env, VITE_SENTRY_DSN: "", SENTRY_AUTH_TOKEN: "" },
    ),
  ]);
  // `@clanki/db/migrations` looks for them next to the folder of the bundle.
  cpSync(join(repository, "packages/db/drizzle"), join(server, "drizzle"), { recursive: true });
  writeManifest(server, {
    private: true,
    type: "module",
    // Exact versions, because only these were tested.
    dependencies: Object.fromEntries(
      Object.entries(NOT_BUNDLED).map(([name, user]) => [
        name,
        readVersion(join(repository, user, "node_modules", name)),
      ]),
    ),
  });
  // Real folders, because the installer does not keep the links of pnpm.
  await run(
    "pnpm",
    ["install", "--prod", "--ignore-workspace", "--config.node-linker=hoisted"],
    server,
  );
}

async function buildApp() {
  await bundle(desktop, "src/main.ts", app, ["electron"]);
  writeManifest(app, {
    name: "clanki",
    productName: "Clanki",
    version,
    type: "module",
    main: "main.mjs",
  });
}

rmSync(output, { recursive: true, force: true });
await Promise.all([buildServer(), buildApp()]);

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
    directories: { output: join(output, "installer") },
    electronVersion: readVersion(dirname(require.resolve("electron/package.json"))),
    electronDist: dirname(electronApp),
    files: ["main.mjs", "package.json"],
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
      icon: join(desktop, "assets/icon.png"),
      notarize: signed,
      ...(signed ? {} : { identity: null }),
    },
    // Where the app looks for updates. This also writes `latest-mac.yml`, which a release needs.
    publish: { provider: "github", owner: "clanki-ai", repo: "assistant" },
  },
});
