import cronstrue from "cronstrue";

import type { ScheduleTrigger } from "./types.ts";

/** Null for a broken expression: an approval shows what the AI wrote before the server checks it. */
export function describeCron(cron: string): string | null {
  try {
    return cronstrue.toString(cron, { use24HourTimeFormat: true });
  } catch {
    return null;
  }
}

export const describeSchedule = ({ cron, timeZone }: ScheduleTrigger) =>
  `${describeCron(cron) ?? cron} (${timeZone})`;
