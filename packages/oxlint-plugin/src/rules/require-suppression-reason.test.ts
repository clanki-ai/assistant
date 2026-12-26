import { ruleTester } from "../testing/rule-tester.ts";
import { requireSuppressionReason } from "./require-suppression-reason.ts";

ruleTester.run("require-suppression-reason", requireSuppressionReason, {
  valid: [
    "// oxlint-disable-next-line no-console -- the script reports to the terminal\nconsole.log(1);",
    "// The script reports to the terminal.\n// oxlint-disable-next-line no-console\nconsole.log(1);",
    "// The fixture is wrong on purpose.\n// @ts-expect-error\n// oxlint-disable-next-line no-unused-vars\nconst value: number = 'text';",
    "// @ts-expect-error the fixture is wrong on purpose\nconst value: number = 'text';",
    "/* oxlint-enable no-console */",
  ],
  invalid: [
    {
      code: "// oxlint-disable-next-line no-console\nconsole.log(1);",
      errors: [{ message: /end the directive with `-- reason`/ }],
    },
    {
      code: "const a = 1;\n// @ts-expect-error\nconst value: number = 'text';",
      errors: [{ message: /write the reason after the directive/ }],
    },
    {
      code: "// @ts-ignore:\nconst value: number = 'text';",
      errors: 1,
    },
  ],
});
