import { ruleTester } from "../testing/rule-tester.ts";
import { noRawErrorAlert } from "./no-raw-error-alert.ts";

ruleTester.run("no-raw-error-alert", noRawErrorAlert, {
  valid: [
    { filename: "a.tsx", code: `const a = <Alert>Saved</Alert>;` },
    { filename: "a.tsx", code: `const a = <Button variant="destructive">Delete</Button>;` },
    { filename: "a.tsx", code: `const a = <ErrorAlert title="Could not save" error={error} />;` },
  ],
  invalid: [
    { filename: "a.tsx", code: `const a = <Alert variant="destructive">No</Alert>;`, errors: 1 },
    {
      filename: "a.tsx",
      code: `const a = <Alert variant={failed ? "destructive" : "default"}>No</Alert>;`,
      errors: 1,
    },
  ],
});
