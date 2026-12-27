import { expect, it } from "vite-plus/test";

import { parseClaudeLimits } from "./limits.ts";

const resets_at = "2026-01-08T15:00:00+00:00";
const resetsAt = new Date(resets_at);

it("gives the limits that Claude Code knows, with the period of each", () => {
  const limits = parseClaudeLimits({
    rate_limits_available: true,
    rate_limits: {
      five_hour: { utilization: 0, resets_at: null },
      seven_day: { utilization: 38, resets_at },
      seven_day_opus: null,
      model_scoped: [
        { display_name: "Fable", utilization: 104, resets_at },
        { display_name: "Unknown", utilization: null, resets_at: null },
      ],
    },
  });

  const week = { startedAt: new Date("2026-01-01T15:00:00Z"), resetsAt };
  expect(limits).toStrictEqual([
    { id: "session", name: "Session", usedPercent: 0 },
    { id: "week", name: "Weekly", usedPercent: 38, ...week },
    { id: "week:Fable", name: "Fable", usedPercent: 100, ...week },
  ]);
});

it("tells a plan without limits from limits that could not be read", () => {
  expect(parseClaudeLimits({ rate_limits_available: false, rate_limits: null })).toStrictEqual([]);
  expect(parseClaudeLimits({ rate_limits_available: true, rate_limits: null })).toBeNull();
  expect(() => parseClaudeLimits({ usage: "new" })).toThrow("rate_limits_available");
});
