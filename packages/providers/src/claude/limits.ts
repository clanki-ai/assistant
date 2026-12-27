import type { UsageLimit } from "@clanki/contracts/providers/limits";
import { z } from "zod";

const HOUR = 60 * 60 * 1000;
const SESSION = 5 * HOUR;
const WEEK = 7 * 24 * HOUR;

const windowSchema = z.object({
  utilization: z.number().nullable(),
  resets_at: z.coerce.date().nullable(),
});

/** Checked, because the SDK calls this experimental. */
const usageSchema = z.object({
  rate_limits_available: z.boolean(),
  rate_limits: z
    .object({
      five_hour: windowSchema.nullish(),
      seven_day: windowSchema.nullish(),
      model_scoped: z.array(windowSchema.extend({ display_name: z.string() })).nullish(),
    })
    .nullable(),
});

function toLimit(
  { id, name, length }: { id: string; name: string; length: number },
  window: z.infer<typeof windowSchema> | null | undefined,
): UsageLimit[] {
  if (!window || window.utilization === null) {
    return [];
  }
  const { utilization, resets_at: resetsAt } = window;
  return [
    {
      id,
      name,
      usedPercent: Math.min(100, Math.max(0, utilization)),
      ...(resetsAt && { resetsAt, startedAt: new Date(resetsAt.getTime() - length) }),
    },
  ];
}

/** Null when the plan has limits, but Claude Code could not get them. */
export function parseClaudeLimits(usage: unknown): UsageLimit[] | null {
  const { rate_limits_available: hasLimits, rate_limits: limits } = usageSchema.parse(usage);
  if (!hasLimits) {
    return [];
  }
  return (
    limits && [
      ...toLimit({ id: "session", name: "Session", length: SESSION }, limits.five_hour),
      ...toLimit({ id: "week", name: "Weekly", length: WEEK }, limits.seven_day),
      ...(limits.model_scoped ?? []).flatMap((window) => {
        const name = window.display_name;
        return toLimit({ id: `week:${name}`, name, length: WEEK }, window);
      }),
    ]
  );
}
