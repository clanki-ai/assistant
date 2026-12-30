import { ruleTester } from "../testing/rule-tester.ts";
import { noServiceClass } from "./no-service-class.ts";

ruleTester.run("no-service-class", noServiceClass, {
  valid: [
    `export const Db = Context.Service<Db, { readonly query: Query }>("@clanki/db/Db");`,
    `class NotFound extends AppError {}`,
    `class NotFound extends Data.TaggedError("NotFound") {}`,
  ],
  invalid: [
    { code: `class Db extends Context.Service<Db, Shape>()("@clanki/db/Db") {}`, errors: 1 },
    { code: `const Db = class extends Context.Service()("@clanki/db/Db") {};`, errors: 1 },
  ],
});
