import { definePlugin } from "vite-plus/lint/plugins";

import { apiRouteRequiresSession } from "./rules/api-route-requires-session.ts";
import { noDbTransaction } from "./rules/no-db-transaction.ts";
import { noDroppedEffectError } from "./rules/no-dropped-effect-error.ts";
import { noEmDashCopy } from "./rules/no-em-dash-copy.ts";
import { noGetDbInEffect } from "./rules/no-get-db-in-effect.ts";
import { noHooklessUseFunction } from "./rules/no-hookless-use-function.ts";
import { noManualMemo } from "./rules/no-manual-memo.ts";
import { noRawErrorAlert } from "./rules/no-raw-error-alert.ts";
import { noRawSchema } from "./rules/no-raw-schema.ts";
import { noRealTimeWaitInTests } from "./rules/no-real-time-wait-in-tests.ts";
import { noTestInLoop } from "./rules/no-test-in-loop.ts";
import { noTestTimeoutOrUnreasonedSkip } from "./rules/no-test-timeout-or-unreasoned-skip.ts";
import { noThrowInEffect } from "./rules/no-throw-in-effect.ts";
import { noUnreasonedStateSync } from "./rules/no-unreasoned-state-sync.ts";
import { noVoidEffect } from "./rules/no-void-effect.ts";
import { noWallClockInTests } from "./rules/no-wall-clock-in-tests.ts";
import { noWebMarkupInNativeApp } from "./rules/no-web-markup-in-native-app.ts";
import { requireErrorCause } from "./rules/require-error-cause.ts";
import { requireSuppressionReason } from "./rules/require-suppression-reason.ts";
import { rowsOnlyWrites } from "./rules/rows-only-writes.ts";

export default definePlugin({
  meta: { name: "clanki" },
  rules: {
    "api-route-requires-session": apiRouteRequiresSession,
    "no-db-transaction": noDbTransaction,
    "no-dropped-effect-error": noDroppedEffectError,
    "no-em-dash-copy": noEmDashCopy,
    "no-get-db-in-effect": noGetDbInEffect,
    "no-hookless-use-function": noHooklessUseFunction,
    "no-manual-memo": noManualMemo,
    "no-raw-error-alert": noRawErrorAlert,
    "no-raw-schema": noRawSchema,
    "no-real-time-wait-in-tests": noRealTimeWaitInTests,
    "no-test-in-loop": noTestInLoop,
    "no-test-timeout-or-unreasoned-skip": noTestTimeoutOrUnreasonedSkip,
    "no-throw-in-effect": noThrowInEffect,
    "no-unreasoned-state-sync": noUnreasonedStateSync,
    "no-void-effect": noVoidEffect,
    "no-wall-clock-in-tests": noWallClockInTests,
    "no-web-markup-in-native-app": noWebMarkupInNativeApp,
    "require-error-cause": requireErrorCause,
    "require-suppression-reason": requireSuppressionReason,
    "rows-only-writes": rowsOnlyWrites,
  },
});
