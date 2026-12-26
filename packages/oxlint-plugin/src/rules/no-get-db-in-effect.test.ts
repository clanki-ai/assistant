import { ruleTester } from "../testing/rule-tester.ts";
import { noGetDbInEffect } from "./no-get-db-in-effect.ts";

ruleTester.run("no-get-db-in-effect", noGetDbInEffect, {
  valid: [
    "Effect.gen(function* () { yield* query((db) => db.select()); });",
    "async function list() { return getDb().select(); }",
  ],
  invalid: [
    { code: "Effect.gen(function* () { const db = getDb(); });", errors: [{ message: /query/ }] },
    { code: "const list = () => Effect.promise(() => getDb().select());", errors: 1 },
  ],
});
