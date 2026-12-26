import { definePlugin } from "vite-plus/lint/plugins";

import { noDbTransaction } from "./rules/no-db-transaction.ts";
import { noEmDashCopy } from "./rules/no-em-dash-copy.ts";
import { noTestInLoop } from "./rules/no-test-in-loop.ts";
import { packageBoundaries } from "./rules/package-boundaries.ts";
import { requireSuppressionReason } from "./rules/require-suppression-reason.ts";

export default definePlugin({
  meta: { name: "clanki" },
  rules: {
    "no-db-transaction": noDbTransaction,
    "no-em-dash-copy": noEmDashCopy,
    "no-test-in-loop": noTestInLoop,
    "package-boundaries": packageBoundaries,
    "require-suppression-reason": requireSuppressionReason,
  },
});
