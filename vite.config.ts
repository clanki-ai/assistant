import { existsSync } from "node:fs";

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
    name: "clanki:start-server-runtime",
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
  fmt: {
    ignorePatterns: ["src/routeTree.gen.ts"],
  },
  lint: {
    plugins: ["typescript", "unicorn", "oxc", "react", "vitest", "import"],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    categories: {
      correctness: "error",
      suspicious: "error",
    },
    rules: {
      "react/react-in-jsx-scope": "off",
      "typescript/await-thenable": "error",
      "typescript/no-floating-promises": "error",
      "typescript/no-misused-promises": "error",
      "typescript/no-unnecessary-condition": "error",
      "typescript/prefer-nullish-coalescing": "error",
      "typescript/no-unnecessary-type-assertion": "error",
      "typescript/no-unsafe-argument": "error",
      "typescript/no-unsafe-assignment": "error",
      "typescript/no-unsafe-call": "error",
      "typescript/no-unsafe-member-access": "error",
      "typescript/no-unsafe-return": "error",
      "typescript/restrict-template-expressions": "error",
      "typescript/consistent-type-imports": [
        "error",
        {
          prefer: "type-imports",
          fixStyle: "separate-type-imports",
        },
      ],
      "import/no-cycle": "error",
      "vite-plus/prefer-vite-plus-imports": "error",
      "vite-plus/vitest-matcher-types": "error",
    },
    env: {
      builtin: true,
    },
    ignorePatterns: ["dist/**", "node_modules/**", "src/routeTree.gen.ts"],
    overrides: [
      {
        files: ["**/*.{test,spec}.{ts,tsx}"],
        env: {
          vitest: true,
        },
      },
    ],
    jsPlugins: [
      {
        name: "vite-plus",
        specifier: "vite-plus/oxlint-plugin",
      },
    ],
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
  resolve: { tsconfigPaths: true },
  // The auth origin contains the port, so do not silently move to another one.
  server: { host, port, strictPort: true, fs: { deny: privateFiles } },
  build: {
    // Generate maps for Sentry upload without exposing sourceMappingURL in bundles.
    sourcemap: uploadSourcemaps ? "hidden" : false,
  },
  plugins: lazyPlugins(() => [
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
  ]),
});

export default config;
