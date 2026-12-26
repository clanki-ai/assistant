import { ruleTester } from "../testing/rule-tester.ts";
import { noTestTimeoutOrUnreasonedSkip } from "./no-test-timeout-or-unreasoned-skip.ts";

const filename = "a.test.ts";

ruleTester.run("no-test-timeout-or-unreasoned-skip", noTestTimeoutOrUnreasonedSkip, {
  valid: [
    { filename, code: "it('works', () => {});" },
    { filename, code: "it.runIf(process.platform === 'darwin')('works', () => {});" },
    { filename, code: "// #123 the server is down\nit.skip('works', () => {});" },
    { filename, code: "await vi.waitFor(check, { timeout: 1000 });" },
    { filename: "a.ts", code: "it('works', () => {}, 1000);" },
  ],
  invalid: [
    { filename, code: "it('works', () => {}, 1000);", errors: [{ message: /^A timeout/ }] },
    { filename, code: "it('works', { timeout: 1000 }, () => {});", errors: 1 },
    { filename, code: "it.each([1])('works', { retry: 2 }, () => {});", errors: 1 },
    { filename, code: "beforeAll(() => {}, 1000);", errors: 1 },
    { filename, code: "vi.setConfig({ testTimeout: 1000 });", errors: 1 },
    {
      filename,
      code: "// flaky\ndescribe.skip('a', () => {});",
      errors: [{ message: /^Name the issue/ }],
    },
    { filename, code: "it.todo('works');", errors: 1 },
  ],
});
