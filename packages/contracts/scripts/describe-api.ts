import * as Schema from "effect/Schema";

import { type Method, METHODS } from "../src/api/contract.ts";
import * as endpoints from "../src/api/endpoints.ts";
import { API_VERSION } from "../src/api/schemas.ts";
import { chatStreamEventSchema } from "../src/chats/types.ts";
import { changeEventSchema } from "../src/topics.ts";

/** Prints what goes over the wire. `check-api-version.ts` also runs this next to the sources of a release. */
const describe = (schema: Schema.Constraint) =>
  JSON.stringify(
    Schema.toJsonSchemaDocument(schema, {
      includeAnnotationKey: (key) => key === "additionalProperties",
    }),
  );

type Schemas = Record<"data" | "body" | "query", Schema.Constraint>;
type Api = { path: string; endpoints: Partial<Record<Method, Schemas>> };

const parts = new Map([
  ["Events of a chat", describe(chatStreamEventSchema)],
  ["Events of changes", describe(changeEventSchema)],
]);
for (const { path, endpoints: byMethod } of Object.values<Api>(endpoints)) {
  for (const method of METHODS) {
    const found = byMethod[method];
    if (found) {
      parts.set(`${method} ${path}, answer`, describe(found.data));
      parts.set(`${method} ${path}, body`, describe(found.body));
      parts.set(`${method} ${path}, query`, describe(found.query));
    }
  }
}
process.stdout.write(JSON.stringify({ version: API_VERSION, parts: Object.fromEntries(parts) }));
