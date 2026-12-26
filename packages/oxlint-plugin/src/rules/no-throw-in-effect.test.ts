import { ruleTester } from "../testing/rule-tester.ts";
import { noThrowInEffect } from "./no-throw-in-effect.ts";

ruleTester.run("no-throw-in-effect", noThrowInEffect, {
  valid: [
    "Effect.gen(function* () { return yield* Effect.fail(new NotFound()); });",
    "function* ids() { throw new Error('No ids'); }",
  ],
  invalid: [
    {
      code: "Effect.gen(function* () { if (!row) { throw new NotFound(); } });",
      errors: [{ message: /Effect\.fail/ }],
    },
    { code: "Effect.fn('find')(function* () { throw new NotFound(); });", errors: 1 },
  ],
});
