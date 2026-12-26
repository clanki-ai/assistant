import { existsSync } from "node:fs";
import { Server } from "node:http";
import { join } from "node:path";

import {
  defineConfig,
  isRunnableDevEnvironment,
  normalizePath,
  type Plugin,
  lazyPlugins,
} from "vite-plus";
import { devtools } from "@tanstack/devtools-vite";

import { tanstackStart } from "@tanstack/react-start/plugin/vite";

import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";

import { loadCheckoutHome } from "@clanki/home";

import { parseConfig } from "@clanki/server/config";
import { claimLoopback } from "@clanki/server/http-server";
import type * as ServerEntryModule from "./src/server.ts";

type ServerEntry = typeof ServerEntryModule;

// Settings and data belong to the checkout, not to this package.
const repository = join(import.meta.dirname, "../..");
const envFile = join(repository, ".env");
// Vite only exposes `.env` to browser code; the server reads `process.env`.
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

loadCheckoutHome();

// Vitest loads this file too. It only needs the path here, so the check that tests set a home can wait.
const { host, port, dataDir } = parseConfig({ ...process.env, VITEST: undefined });
const uploadSourcemaps = Boolean(process.env.SENTRY_AUTH_TOKEN);

/**
 * Files the development server must never send. It answers for everything in the
 * project before the app checks a session, and in a git worktree the data directory
 * is in there.
 */
const privateFiles = [
  // Setting `server.fs.deny` replaces Vite's own list, so this repeats it.
  ".env",
  ".env.*",
  "*.{crt,pem,key,p12,pfx,cer,der}",
  ".npmrc",
  ".yarnrc.yml",
  "**/.git/**",
  // Also what the desktop app and other data directories keep there.
  "**/.data/**",
  `${normalizePath(dataDir).replaceAll(/[\\$^*+?.()[\]{}|!@]/g, String.raw`\$&`)}/**`,
];

/** Applies migrations and starts background jobs with the dev server, not at the first request. */
function startServerRuntime(): Plugin {
  return {
    name: "clanki:start-server-runtime",
    apply: "serve",
    configureServer(server) {
      const { httpServer } = server;
      httpServer?.once("listening", () => {
        const { ssr } = server.environments;
        if (!isRunnableDevEnvironment(ssr)) {
          return;
        }
        ssr.runner
          .import<ServerEntry>("/src/server.ts")
          .then(async (entry) => {
            // It is never HTTP/2, which needs a certificate in this file.
            if (httpServer instanceof Server) {
              await claimLoopback(httpServer, { host, port });
            }
            await entry.startRuntime();
            await entry.printWayIn();
          })
          .catch((error: unknown) => {
            server.config.logger.error(String(error));
            process.exit(1);
          });
      });
    },
  };
}

const config = defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
  },
  envDir: repository,
  // Tests set this for the servers they start. Servers that share a cache replace each other's files
  // while pages still load them ("Outdated Optimize Dep"). Has to be in a `node_modules` folder, or the
  // React Compiler goes through every dependency.
  cacheDir: process.env.CLANKI_VITE_CACHE,
  resolve: { tsconfigPaths: true },
  // The server's own address contains the port, so do not silently move to another one.
  server: { host, port, strictPort: true, fs: { deny: privateFiles } },
  build: {
    // Generate maps for Sentry upload without exposing sourceMappingURL in bundles.
    sourcemap: uploadSourcemaps ? "hidden" : false,
  },
  plugins: lazyPlugins(() => [
    // Its copy of the log between server and browser goes to `localhost`, where another program can
    // listen, and to anyone who asks the server for it.
    devtools({ consolePiping: { enabled: false } }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
    babel({
      // Babel looks for the compiler here instead of in the folder the server was started from.
      cwd: import.meta.dirname,
      presets: [reactCompilerPreset()],
    }),
    uploadSourcemaps &&
      sentryVitePlugin({
        authToken: process.env.SENTRY_AUTH_TOKEN,
        org: process.env.SENTRY_ORG,
        project: process.env.SENTRY_PROJECT,
        sourcemaps: {
          filesToDeleteAfterUpload: [join(import.meta.dirname, "dist/**/*.map")],
        },
      }),
    startServerRuntime(),
  ]),
});

export default config;
