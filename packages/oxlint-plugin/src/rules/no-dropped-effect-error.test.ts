import { ruleTester } from "../testing/rule-tester.ts";
import { noDroppedEffectError } from "./no-dropped-effect-error.ts";

ruleTester.run("no-dropped-effect-error", noDroppedEffectError, {
  valid: [
    "work.pipe(Effect.catchTag('NotFound', () => Effect.void));",
    "work.pipe(Effect.catchCause((cause) => report(cause)));",
    "promise.catch(() => undefined);",
  ],
  invalid: [
    {
      code: "work.pipe(Effect.catch(() => Effect.succeed([])));",
      errors: [{ message: /catchTag/ }],
    },
    { code: "Effect.catchCause(work, () => Effect.void);", errors: 1 },
    { code: "work.pipe(Effect.ignore);", errors: 1 },
  ],
});
