import { vi } from "vite-plus/test";
import * as Effect from "effect/Effect";

import type { ReportError } from "@clanki/contracts/errors";

import {
  automationRunHandler,
  Automations,
  type AutomationsOptions,
} from "../automations/service.ts";

const notPartOfThis = () => Effect.die(new Error("Not part of this test"));

export const automationsWith = (options: Partial<AutomationsOptions<never>> = {}) =>
  Automations.layer({
    generate: notPartOfThis,
    sendNotification: notPartOfThis,
    startTask: notPartOfThis,
    useWebsite: notPartOfThis,
    onError: vi.fn<ReportError>(),
    ...options,
  });

/** What the job runner does with the job of a run. */
export function handleRun(job: { automationId: number; eventId: string }) {
  const { automationId, eventId } = job;
  const payload = JSON.stringify({ automationId, eventId });
  return {
    execute: automationRunHandler.run(payload, { checkpoint: Effect.void }),
    recordFailure: (error: Error) => automationRunHandler.onFailed(payload, error),
  };
}
