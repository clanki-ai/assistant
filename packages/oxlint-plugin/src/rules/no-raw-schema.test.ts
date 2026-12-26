import { ruleTester } from "../testing/rule-tester.ts";
import { noRawSchema } from "./no-raw-schema.ts";

ruleTester.run("no-raw-schema", noRawSchema, {
  valid: [
    `const book = Schema.Struct({ pages: Schema.Finite, title: trimmed({ maxLength: 9 }) });`,
    `const book = Schema.Struct({ note: Schema.optionalKey(Schema.String), tags: recordOf(tag) });`,
    `const pages = Number(text);`,
    `import * as Schema from "effect/Schema";`,
  ],
  invalid: [
    { code: `const book = Schema.Struct({ pages: Schema.Number });`, errors: 1 },
    { code: `const book = Schema.Struct({ note: Schema.optional(Schema.String) });`, errors: 1 },
    { code: `const tags = Schema.Record(Schema.String, tag);`, errors: 1 },
    { code: `const nothing = Schema.Struct({});`, errors: 1 },
    { code: `import * as Sch from "effect/Schema";`, errors: 1 },
    { code: `import { Number as Pages } from "effect/Schema";`, errors: 1 },
    { code: `const { Number: Pages } = Schema;`, errors: 1 },
    { code: `const pages = Schema["Number"];`, errors: 1 },
  ],
});
