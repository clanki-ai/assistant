/** Builds the npm package `clanki` in `dist/npm`. Nothing here publishes it. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { build } from "vite-plus/pack";

import { OLDEST_NODE } from "../apps/server/bin/oldest-node.ts";

const repository = dirname(import.meta.dirname);
const server = join(repository, "apps/server");
const output = join(repository, "dist/npm");

/** They find their binaries on disk. Each with the package that uses it. */
const NOT_BUNDLED = { "@libsql/client": "packages/db", "@cursor/sdk": "packages/providers" };

function readVersion(folder: string): string {
  const file = join(repository, folder, "package.json");
  const manifest: unknown = JSON.parse(readFileSync(file, "utf8"));
  assert.ok(typeof manifest === "object" && manifest && "version" in manifest, file);
  assert.ok(typeof manifest.version === "string", file);
  return manifest.version;
}

/** With the settings themselves, because the link to their file leads nowhere on npm. */
function createReadme(): string {
  const readme = readFileSync(join(repository, "README.md"), "utf8");
  const link = "[`.env.example`](.env.example) lists the settings, including Sentry.";
  assert.ok(readme.includes(link), "The README no longer links to the settings.");
  const settings = readFileSync(join(repository, ".env.example"), "utf8");
  return readme.replace(
    link,
    () => `Set these in the environment or in \`~/.clanki/.env\`:\n\n\`\`\`bash\n${settings}\`\`\``,
  );
}

async function buildWebApp() {
  const args = ["--outDir", join(output, "web"), "--logLevel", "warn"];
  const child = spawn("pnpm", ["--filter", "@clanki/web", "exec", "vp", "build", ...args], {
    cwd: repository,
    env: {
      ...process.env,
      VITE_LINK_COMMAND: "npx clanki link",
      // Blank settings win over the ones in `.env`: users must not report to whoever built this.
      VITE_SENTRY_DSN: "",
      SENTRY_AUTH_TOKEN: "",
    },
    stdio: "inherit",
  });
  await once(child, "close");
  assert.equal(child.exitCode, 0, "The web app did not build.");
}

rmSync(output, { recursive: true, force: true });
await Promise.all([
  buildWebApp(),
  build({
    config: false,
    cwd: server,
    entry: "bin/clanki.ts",
    outDir: join(output, "dist"),
    deps: {
      neverBundle: Object.keys(NOT_BUNDLED),
      alwaysBundle: /./,
      onlyBundle: false,
      onlyImport: Object.keys(NOT_BUNDLED),
    },
    dts: false,
    sourcemap: false,
    logLevel: "warn",
  }),
]);
// `@clanki/db/migrations` looks for them next to the folder of the bundle.
cpSync(join(repository, "packages/db/drizzle"), join(output, "drizzle"), { recursive: true });
writeFileSync(join(output, "README.md"), createReadme());
writeFileSync(
  join(output, "package.json"),
  `${JSON.stringify(
    {
      name: "clanki",
      version: readVersion("apps/server"),
      description: "A self-hosted personal assistant that works on your own data",
      type: "module",
      bin: { clanki: "dist/clanki.mjs" },
      files: ["dist", "drizzle", "web"],
      engines: { node: `>=${OLDEST_NODE}` },
      // Exact versions, because only these were tested.
      dependencies: Object.fromEntries(
        Object.entries(NOT_BUNDLED).map(([name, user]) => [
          name,
          readVersion(join(user, "node_modules", name)),
        ]),
      ),
    },
    null,
    2,
  )}\n`,
);
