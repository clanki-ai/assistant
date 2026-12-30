import { expect, it } from "vite-plus/test";

import { formatTime } from "./format-time.ts";

it("names the days around now, and leaves out the current year", () => {
  const now = new Date(2026, 11, 31, 9);
  const describe = (date: Date) => formatTime(date, now).replace(/ at .*/, "");
  expect(describe(new Date(2026, 11, 30, 23, 59))).toBe("yesterday");
  expect(describe(new Date(2026, 11, 31))).toBe("today");
  expect(describe(new Date(2027, 0, 1, 8))).toBe("tomorrow");
  expect(describe(new Date(2026, 11, 5))).not.toContain("2026");
  expect(describe(new Date(2025, 11, 31))).toContain("2025");
});
