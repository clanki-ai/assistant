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

import { parseConfig } from "./src/config/index.ts";
import { claimLoopback } from "./src/lib/http-server.ts";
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

/**
 * What the first page loads. The router loads components later, so what it imports does not include
 * them. A file that is missing here only makes that page slower.
 */
const firstPageFiles = [
  "/src/client.tsx",
  "/src/router.tsx",
  "/src/components/AppSidebar.tsx",
  "/src/components/GmailNotice.tsx",
  "/src/components/SessionGuard.tsx",
  "/src/components/chat/Chat.tsx",
  "/src/components/settings/SettingsDialog.tsx",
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
            // Compiles them while the browser or desktop app still opens. Vite's own `server.warmup`
            // does so earlier, which delays the start of the server by more than it saves.
            await Promise.all(
              firstPageFiles.map((file) => server.environments.client.warmupRequest(file)),
            );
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
