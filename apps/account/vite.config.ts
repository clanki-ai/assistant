import { join } from "node:path";

import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      // The deployed Worker, so that the tests show what it refuses.
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          AUTH_SECRET: "only-for-tests-0123456789abcdefghijkl",
          MIGRATIONS: await readD1Migrations(join(import.meta.dirname, "migrations")),
        },
        // In place of `apps/relay`.
        workers: [
          {
            name: "clanki-relay",
            modules: true,
            compatibilityDate: "2026-12-01",
            durableObjects: { SERVERS: { className: "ServerRelay", useSQLite: true } },
            script: `
              import { DurableObject } from "cloudflare:workers";
              export class ServerRelay extends DurableObject { endAccount() {} }
              export default {};
            `,
          },
        ],
      },
    })),
  ],
  test: {
    include: ["src/**/*.test.ts"],
  },
});
