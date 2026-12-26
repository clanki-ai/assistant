import { defineConfig } from "vite-plus";

/** Only the logic is tested here. Screens are checked in the simulator. */
export default defineConfig({
  // What Metro fills in. Tests of a development build set it themselves.
  define: { __DEV__: "globalThis.__DEV__ === true" },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
