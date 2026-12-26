import { ruleTester } from "../testing/rule-tester.ts";
import { noRealTimeWaitInTests } from "./no-real-time-wait-in-tests.ts";

const filename = "a.test.ts";

ruleTester.run("no-real-time-wait-in-tests", noRealTimeWaitInTests, {
  valid: [
    { filename, code: "const timer = setTimeout(stop, 10);" },
    { filename, code: "await new Promise((resolve) => server.on('close', resolve));" },
    {
      filename: "a.ts",
      code: "import { setTimeout } from 'node:timers/promises';\nawait setTimeout(10);",
    },
  ],
  invalid: [
    {
      filename,
      code: "import { setTimeout as sleep } from 'node:timers/promises';\nawait sleep(10);",
      errors: [{ message: /^A test that waits for real time/ }],
    },
    {
      filename,
      code: "import * as timers from 'node:timers/promises';\nawait timers.setTimeout(10);",
      errors: 1,
    },
    { filename, code: "await new Promise((resolve) => setTimeout(resolve, 10));", errors: 1 },
  ],
});
