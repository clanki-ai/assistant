import { ruleTester } from "../testing/rule-tester.ts";
import { noTestInLoop } from "./no-test-in-loop.ts";

ruleTester.run("no-test-in-loop", noTestInLoop, {
  valid: [
    { filename: "a.test.ts", code: "it.each([1, 2])('works for %d', (n) => {});" },
    {
      filename: "a.test.ts",
      code: "it('loops inside', () => { for (const n of [1]) expect(n).toBe(1); });",
    },
    { filename: "a.ts", code: "for (const n of [1]) it('is not a test file', () => {});" },
  ],
  invalid: [
    {
      filename: "a.test.ts",
      code: "for (const n of [1, 2]) { it(String(n), () => {}); }",
      errors: [{ message: "Do not call `it` in a loop. Use `it.each(cases)` instead." }],
    },
    {
      filename: "a.test.ts",
      code: "for (const n of [1]) describe.skip('a', () => { it('b', () => {}); });",
      errors: 1,
    },
    {
      filename: "a.test.ts",
      code: "for (const n of [1]) it.runIf(n > 0)('c', () => {});",
      errors: 1,
    },
  ],
});
