import { existsSync } from "node:fs";
import { join } from "node:path";

import { defineConfig, lazyPlugins, type Plugin } from "vite-plus";
import { devtools } from "@tanstack/devtools-vite";

import { tanstackRouter } from "@tanstack/router-plugin/vite";

import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";

import { collectLicenses } from "./licenses.ts";

const repository = join(import.meta.dirname, "../..");
const envFile = join(repository, ".env");
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const uploadSourcemaps = Boolean(process.env.SENTRY_AUTH_TOKEN);

/** The development server answers for the whole project before the app checks a session. */
const privateFiles = [
  // Setting `server.fs.deny` replaces Vite's own list, so this repeats it.
  ".env",
  ".env.*",
  "*.{crt,pem,key,p12,pfx,cer,der}",
  ".npmrc",
  ".yarnrc.yml",
  "**/.git/**",
  "**/.data/**",
];

/** Vite on its own would serve the project without the checks of our server. */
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

/** Vite puts them behind the scripts, which take every connection, and nothing shows until then. */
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

/** A module with the list, which only the page that shows it loads. */
function listLicenses(): Plugin {
  const id = "virtual:licenses";
  return {
    name: "clanki:licenses",
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load: (loaded) =>
      loaded === `\0${id}` ? `export default ${JSON.stringify(collectLicenses())};` : null,
  };
}

const config = defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
  },
  envDir: repository,
  // Servers that share a cache break each other's pages. Has to be in a `node_modules` folder, or the
  // React Compiler goes through every dependency.
  ...(process.env.CLANKI_VITE_CACHE ? { cacheDir: process.env.CLANKI_VITE_CACHE } : {}),
  // `packages/client` has its own React for its types, and two of them do not work together.
  resolve: { tsconfigPaths: true, dedupe: ["react", "react-dom"] },
  server: { fs: { deny: privateFiles } },
  build: {
    // Hidden, so that no script tells where its map is.
    sourcemap: uploadSourcemaps ? "hidden" : false,
    // Without it, a change to one file gives a new name to every file that imports it.
    chunkImportMap: true,
    rolldownOptions: {
      output: {
        // A file of its own, so that a browser keeps it when only the app changes.
        codeSplitting: {
          groups: [{ name: "react-dom", test: /\/node_modules\/(react-dom|scheduler)\// }],
        },
      },
    },
  },
  plugins: lazyPlugins(() => [
    // Must stay first. Its log goes to anyone who asks the server for it.
    devtools({ consolePiping: { enabled: false } }),
    tailwindcss(),
    tanstackRouter({ autoCodeSplitting: true }),
    viteReact(),
    babel({
      // Or Babel looks for the compiler in the folder the server was started from.
      cwd: import.meta.dirname,
      presets: [reactCompilerPreset()],
    }),
    uploadSourcemaps &&
      sentryVitePlugin({
        sourcemaps: {
          filesToDeleteAfterUpload: [join(import.meta.dirname, "dist/**/*.map")],
        },
      }),
    requireOwnServer(),
    loadStylesFirst(),
    listLicenses(),
  ]),
});

export default config;
