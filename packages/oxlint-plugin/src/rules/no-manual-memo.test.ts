import { ruleTester } from "../testing/rule-tester.ts";
import { noManualMemo } from "./no-manual-memo.ts";

ruleTester.run("no-manual-memo", noManualMemo, {
  valid: ["const total = items.length;", "const value = cache.useMemo();"],
  invalid: [
    { code: "const total = useMemo(() => items.length, [items]);", errors: 1 },
    { code: "const onClick = React.useCallback(() => {}, []);", errors: 1 },
    {
      code: "function Item() { 'use no memo'; return null; }",
      errors: [{ message: /^Drop "use no memo"/ }],
    },
  ],
});
