import { ruleTester } from "../testing/rule-tester.ts";
import { noWallClockInTests } from "./no-wall-clock-in-tests.ts";

const filename = "a.test.ts";

ruleTester.run("no-wall-clock-in-tests", noWallClockInTests, {
  valid: [
    { filename, code: "const at = new Date('2026-01-01T00:00:00Z');" },
    { filename, code: "vi.setSystemTime(Date.now() + 60_000);" },
    { filename, code: "clock.mockReturnValue(Date.now());" },
    { filename: "a.ts", code: "const at = Date.now();" },
  ],
  invalid: [
    { filename, code: "const at = Date.now();", errors: [{ message: /reads the clock/ }] },
    { filename, code: "const at = new Date().toISOString();", errors: 1 },
    { filename, code: "const start = performance.now();", errors: 1 },
  ],
});
