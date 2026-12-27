import { expect, it } from "vite-plus/test";

import { describeLimit } from "./limits.ts";

const now = Date.UTC(2026, 0, 10, 12);
const inHours = (hours: number) => new Date(now + hours * 60 * 60 * 1000);
const limit = { id: "week", name: "Weekly", usedPercent: 30 };

it.each([
  [0.2, "70% left · resets in 12m"],
  [3.5, "70% left · resets in 3h 30m"],
  [138.2, "70% left · resets in 5d 18h"],
  [-1, "70% left · resets now"],
])("says how long a limit still lasts, with %s hours to go", (hours, text) => {
  expect(describeLimit({ ...limit, resetsAt: inHours(hours) }, now).text).toBe(text);
});

it("compares with even spending only when it knows the whole period", () => {
  const resetsAt = inHours(6);

  expect(describeLimit({ ...limit, startedAt: inHours(-18), resetsAt }, now).evenLeft).toBe(25);
  expect(describeLimit({ ...limit, resetsAt }, now).evenLeft).toBeNull();
  expect(describeLimit(limit, now)).toStrictEqual({ left: 70, evenLeft: null, text: "70% left" });
});
