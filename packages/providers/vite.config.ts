import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Most tests start the vendor's real program a few times.
    testTimeout: 20_000,
  },
});
