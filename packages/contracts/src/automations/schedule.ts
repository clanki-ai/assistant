import cronstrue from "cronstrue";

/** Null for a broken expression: an approval shows what the AI wrote before the server checks it. */
export function describeCron(cron: string): string | null {
  try {
    return cronstrue.toString(cron, { use24HourTimeFormat: true });
  } catch {
    return null;
  }
}
