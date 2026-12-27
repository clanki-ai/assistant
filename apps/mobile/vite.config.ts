import { defineConfig } from "vite-plus";

export default defineConfig({
  // Metro fills this in.
  define: { __DEV__: "globalThis.__DEV__ === true" },
  test: {
    include: ["{scripts,src}/**/*.test.ts"],
  },
});
