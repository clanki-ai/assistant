import { existsSync } from "node:fs";
import { join } from "node:path";

import { defineConfig, lazyPlugins, type Plugin } from "vite-plus";
import { devtools } from "@tanstack/devtools-vite";

import { tanstackRouter } from "@tanstack/router-plugin/vite";

import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";

// Settings and data belong to the checkout, not to this package.
const repository = join(import.meta.dirname, "../..");
const envFile = join(repository, ".env");
// The upload to Sentry is set up there. Vite itself only passes it on to the code of the browser.
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const { SENTRY_AUTH_TOKEN: authToken, SENTRY_ORG: org, SENTRY_PROJECT: project } = process.env;
const uploadSourcemaps = authToken !== undefined && authToken !== "";

/**
 * Files the development server must never send. It answers for everything in the
 * project before the app checks a session. `bin/dev.ts` of `apps/server` adds the home of Clanki.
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
];

/** Vite on its own would serve the project without the checks of our server, and without its API. */
function requireOwnServer(): Plugin {
  return {
    name: "clanki:require-own-server",
    apply: "serve",
    configureServer({ config }) {
      if (config.server.middlewareMode === false) {
        throw new Error("Start the development server with `pnpm dev`.");
      }
    },
  };
}

/** Vite puts the styles behind all scripts, which take every connection, and nothing shows until then. */
function loadStylesFirst(): Plugin {
  return {
    name: "clanki:load-styles-first",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler: (html) => {
        const styles = /<link rel="stylesheet"[^>]*>/.exec(html)?.[0];
        if (!styles) {
          throw new Error("The page has no styles.");
        }
        return html.replace(styles, "").replace('<script type="module"', `${styles}\n    $&`);
      },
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
  ...(process.env.CLANKI_VITE_CACHE ? { cacheDir: process.env.CLANKI_VITE_CACHE } : {}),
  // `packages/client` has its own copy of React for its types, and two of them do not work together.
  resolve: { tsconfigPaths: true, dedupe: ["react", "react-dom"] },
  server: { fs: { deny: privateFiles } },
  build: {
    // Generate maps for Sentry upload without exposing sourceMappingURL in bundles.
    sourcemap: uploadSourcemaps ? "hidden" : false,
  },
  plugins: lazyPlugins(() => [
    // Its copy of the log between server and browser goes to `localhost`, where another program can
    // listen, and to anyone who asks the server for it.
    devtools({ consolePiping: { enabled: false } }),
    tailwindcss(),
    tanstackRouter({ autoCodeSplitting: true }),
    viteReact(),
    babel({
      // Babel looks for the compiler here instead of in the folder the server was started from.
      cwd: import.meta.dirname,
      presets: [reactCompilerPreset()],
    }),
    uploadSourcemaps &&
      sentryVitePlugin({
        authToken,
        ...(org ? { org } : {}),
        ...(project ? { project } : {}),
        sourcemaps: {
          filesToDeleteAfterUpload: [join(import.meta.dirname, "dist/**/*.map")],
        },
      }),
    requireOwnServer(),
    loadStylesFirst(),
  ]),
});

export default config;
