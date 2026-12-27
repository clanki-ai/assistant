import { ruleTester } from "../testing/rule-tester.ts";
import { requireSuppressionReason } from "./require-suppression-reason.ts";

ruleTester.run("require-suppression-reason", requireSuppressionReason, {
  valid: [
    "// oxlint-disable-next-line no-console -- the script reports to the terminal\nconsole.log(1);",
    "/* oxlint-enable no-console */",
  ],
  invalid: [
    {
      code: "// oxlint-disable-next-line no-console\nconsole.log(1);",
      errors: [{ message: /end the directive with `-- reason`/ }],
    },
  ],
});
