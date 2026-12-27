import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        // In place of `apps/account`. Tests in which a server has no account replace it.
        workers: [
          {
            name: "clanki-account",
            modules: true,
            compatibilityDate: "2026-12-01",
            script: `
              import { WorkerEntrypoint } from "cloudflare:workers";
              export class Accounts extends WorkerEntrypoint { hasServer() { return true; } }
              export default {};
            `,
          },
        ],
      },
    }),
  ],
  test: {
    include: ["src/**/*.test.ts"],
  },
});
