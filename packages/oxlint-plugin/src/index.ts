import { definePlugin } from "vite-plus/lint/plugins";

import { noDbTransaction } from "./rules/no-db-transaction.ts";
import { noEmDashCopy } from "./rules/no-em-dash-copy.ts";
import { noHooklessUseFunction } from "./rules/no-hookless-use-function.ts";
import { noManualMemo } from "./rules/no-manual-memo.ts";
import { noTestInLoop } from "./rules/no-test-in-loop.ts";
import { noUnreasonedStateSync } from "./rules/no-unreasoned-state-sync.ts";
import { packageBoundaries } from "./rules/package-boundaries.ts";
import { requireSuppressionReason } from "./rules/require-suppression-reason.ts";

export default definePlugin({
  meta: { name: "clanki" },
  rules: {
    "no-db-transaction": noDbTransaction,
    "no-em-dash-copy": noEmDashCopy,
    "no-hookless-use-function": noHooklessUseFunction,
    "no-manual-memo": noManualMemo,
    "no-test-in-loop": noTestInLoop,
    "no-unreasoned-state-sync": noUnreasonedStateSync,
    "package-boundaries": packageBoundaries,
    "require-suppression-reason": requireSuppressionReason,
  },
});
