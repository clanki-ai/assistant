/** Makes programs that run without this repository, for the desktop app and the server on its own. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { build } from "vite-plus/pack";

const repository = join(import.meta.dirname, "../../..");

/** They find their binaries on disk. Each with the package that uses it. */
const NOT_BUNDLED = {
  "@libsql/client": "packages/db",
  "@cursor/sdk": "packages/providers",
  microsandbox: "packages/vm",
};

export function readVersion(folder: string): string {
  const file = join(folder, "package.json");
  const manifest: unknown = JSON.parse(readFileSync(file, "utf8"));
  assert.ok(typeof manifest === "object" && manifest && "version" in manifest, file);
  assert.ok(typeof manifest.version === "string", file);
  return manifest.version;
}

export function writeManifest(folder: string, manifest: Record<string, unknown>): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

export async function run(
  command: string,
  args: string[],
  cwd: string,
  env: Record<string, string> = {},
): Promise<void> {
  const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: "inherit" });
  await once(child, "close");
  assert.equal(child.exitCode, 0, `\`${command} ${args.join(" ")}\` failed.`);
}

/** `entry` has the name of each program with its source. */
export function bundle(
  cwd: string,
  entry: Record<string, string>,
  outDir: string,
  neverBundle: string[] = [],
) {
  return build({
    config: false,
    cwd,
    entry,
    outDir,
    // Another bundle can be in the same folder.
    clean: false,
    deps: { neverBundle, alwaysBundle: /./, onlyBundle: false, onlyImport: neverBundle },
    dts: false,
    sourcemap: false,
    logLevel: "warn",
  });
}

export async function buildWeb(folder: string): Promise<void> {
  await run(
    "pnpm",
    ["--filter", "@clanki/web", "exec", "vp", "build", "--outDir", folder],
    repository,
    // Blank settings win over the ones in `.env`, which are not for a release.
    {
      VITE_SENTRY_RELEASE: process.env.SENTRY_RELEASE ?? "",
      SENTRY_AUTH_TOKEN: process.env.SENTRY_AUTH_TOKEN ?? "",
    },
  );
  // Sentry has them by now, and nobody else needs them.
  for (const map of globSync("**/*.map", { cwd: folder })) {
    rmSync(join(folder, map));
  }
}

/** With its command `clanki`, the web app and what it needs from the registry, for this platform. */
export async function buildServer(folder: string): Promise<void> {
  const dist = join(folder, "dist");
  await Promise.all([
    bundle(
      join(repository, "apps/server"),
      { installed: "bin/installed.ts", clanki: "scripts/clanki.ts" },
      dist,
      Object.keys(NOT_BUNDLED),
    ),
    bundle(join(repository, "packages/server-process"), { host: "src/host.ts" }, dist),
    // `@clanki/db/entity-queries` looks for it next to the bundle.
    bundle(
      join(repository, "packages/db"),
      { "entity-query-process": "src/entity-query-process.ts" },
      dist,
    ),
    buildWeb(join(folder, "web")),
  ]);
  // `@clanki/db/startup` looks for them next to the folder of the bundle.
  cpSync(join(repository, "packages/db/drizzle"), join(folder, "drizzle"), { recursive: true });
  // `bin/installed.ts` reads it. Whoever builds a release decides where its errors go, if anywhere.
  const { SENTRY_DSN = "", SENTRY_RELEASE = "" } = process.env;
  writeFileSync(
    join(folder, "release.env"),
    `SENTRY_DSN=${SENTRY_DSN}\nSENTRY_RELEASE=${SENTRY_RELEASE}\n`,
  );
  writeManifest(folder, {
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
  // Real folders, because an installer does not keep the links of pnpm.
  await run(
    "pnpm",
    ["install", "--prod", "--ignore-workspace", "--config.node-linker=hoisted"],
    folder,
  );
  // The server downloads the program that runs the VM when it first needs it, because
  // it takes 70 MB.
  const system = `${process.platform}-${process.arch}${process.platform === "linux" ? "-gnu" : ""}`;
  const runtime = join(folder, "node_modules/@superradcompany", `microsandbox-${system}`);
  for (const part of ["bin", "lib"]) {
    // Fails when a new version puts it somewhere else.
    rmSync(join(runtime, part), { recursive: true });
  }
}
