import { existsSync } from "node:fs";

import { defineConfig, isRunnableDevEnvironment, normalizePath, type Plugin } from "vite";
import { devtools } from "@tanstack/devtools-vite";
import { VitePWA } from "vite-plugin-pwa";

import { tanstackStart } from "@tanstack/react-start/plugin/vite";

import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";

import { parseConfig } from "./src/config/index.ts";
import type * as ServerEntryModule from "./src/server.ts";

type ServerEntry = typeof ServerEntryModule;

// Vite only exposes `.env` to browser code; the server reads `process.env`.
if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const { host, port, dataDir } = parseConfig(process.env);
const uploadSourcemaps = Boolean(process.env.SENTRY_AUTH_TOKEN);

/**
 * Files the development server must never send. It answers for everything in the
 * project before the app checks a session, and the data directory is in there by
 * default, so that each checkout has its own data at the path production uses.
 */
const privateFiles = [
  // Setting `server.fs.deny` replaces Vite's own list, so this repeats it.
  ".env",
  ".env.*",
  "*.{crt,pem,key,p12,pfx,cer,der}",
  ".npmrc",
  ".yarnrc.yml",
  "**/.git/**",
  `${normalizePath(dataDir).replaceAll(/[\\$^*+?.()[\]{}|!@]/g, String.raw`\$&`)}/**`,
];

/** Applies migrations and starts background jobs with the dev server, not at the first request. */
function startServerRuntime(): Plugin {
  return {
    name: "ontology:start-server-runtime",
    apply: "serve",
    configureServer(server) {
      server.httpServer?.once("listening", () => {
        const { ssr } = server.environments;
        if (!isRunnableDevEnvironment(ssr)) {
          return;
        }
        ssr.runner
          .import<ServerEntry>("/src/server.ts")
          .then((entry) => entry.startRuntime())
          .catch((error: unknown) => {
            server.config.logger.error(String(error));
            process.exit(1);
          });
      });
    },
  };
}

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  // The auth origin contains the port, so do not silently move to another one.
  server: { host, port, strictPort: true, fs: { deny: privateFiles } },
  build: {
    // Generate maps for Sentry upload without exposing sourceMappingURL in bundles.
    sourcemap: uploadSourcemaps ? "hidden" : false,
  },
  plugins: [
    devtools(),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
    babel({
      presets: [reactCompilerPreset()],
    }),
    uploadSourcemaps &&
      sentryVitePlugin({
        authToken: process.env.SENTRY_AUTH_TOKEN,
        org: process.env.SENTRY_ORG,
        project: process.env.SENTRY_PROJECT,
        sourcemaps: {
          filesToDeleteAfterUpload: ["./dist/**/*.map"],
        },
      }),
    startServerRuntime(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.ico", "apple-touch-icon.png", "robots.txt"],
      manifest: {
        name: "Ontology",
        short_name: "Ontology",
        description: "Ontology workspace",
        start_url: "/",
        scope: "/",
        display: "standalone",
        theme_color: "#ffffff",
        background_color: "#ffffff",
        icons: [
          {
            src: "logo192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "logo512.png",
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: "logo512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        navigateFallback: null,
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
      },
      devOptions: {
        enabled: true,
      },
    }),
  ],
});

export default config;
