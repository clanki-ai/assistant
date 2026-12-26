import { definePlugin } from "vite-plus/lint/plugins";

import { packageBoundaries } from "./rules/package-boundaries.ts";

export default definePlugin({
  meta: { name: "clanki" },
  rules: { "package-boundaries": packageBoundaries },
});
