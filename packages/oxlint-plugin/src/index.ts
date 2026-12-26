import { definePlugin } from "vite-plus/lint/plugins";

import { apiRouteRequiresSession } from "./rules/api-route-requires-session.ts";
import { noDbTransaction } from "./rules/no-db-transaction.ts";
import { noEmDashCopy } from "./rules/no-em-dash-copy.ts";
import { noHooklessUseFunction } from "./rules/no-hookless-use-function.ts";
import { noManualMemo } from "./rules/no-manual-memo.ts";
import { noRawErrorAlert } from "./rules/no-raw-error-alert.ts";
import { noRealTimeWaitInTests } from "./rules/no-real-time-wait-in-tests.ts";
import { noRequestOutsideClient } from "./rules/no-request-outside-client.ts";
import { noTestInLoop } from "./rules/no-test-in-loop.ts";
import { noTestTimeoutOrUnreasonedSkip } from "./rules/no-test-timeout-or-unreasoned-skip.ts";
import { noUnreasonedStateSync } from "./rules/no-unreasoned-state-sync.ts";
import { noWallClockInTests } from "./rules/no-wall-clock-in-tests.ts";
import { packageBoundaries } from "./rules/package-boundaries.ts";
import { requireErrorCause } from "./rules/require-error-cause.ts";
import { requireSuppressionReason } from "./rules/require-suppression-reason.ts";
import { rowsOnlyWrites } from "./rules/rows-only-writes.ts";

export default definePlugin({
  meta: { name: "clanki" },
  rules: {
    "api-route-requires-session": apiRouteRequiresSession,
    "no-db-transaction": noDbTransaction,
    "no-em-dash-copy": noEmDashCopy,
    "no-hookless-use-function": noHooklessUseFunction,
    "no-manual-memo": noManualMemo,
    "no-raw-error-alert": noRawErrorAlert,
    "no-real-time-wait-in-tests": noRealTimeWaitInTests,
    "no-request-outside-client": noRequestOutsideClient,
    "no-test-in-loop": noTestInLoop,
    "no-test-timeout-or-unreasoned-skip": noTestTimeoutOrUnreasonedSkip,
    "no-unreasoned-state-sync": noUnreasonedStateSync,
    "no-wall-clock-in-tests": noWallClockInTests,
    "package-boundaries": packageBoundaries,
    "require-error-cause": requireErrorCause,
    "require-suppression-reason": requireSuppressionReason,
    "rows-only-writes": rowsOnlyWrites,
  },
});
