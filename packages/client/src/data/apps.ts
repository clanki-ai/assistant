import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import { appApi, appsApi, rowsApi } from "@clanki/contracts/api/endpoints";
import { identifierSchema, listRowsSchema } from "@clanki/contracts/ontology/types";
import { describeIssues, parseOrNull } from "@clanki/contracts/parse";
import { positiveIntSchema, strictStruct, withDefault } from "@clanki/contracts/schema";

import { composeAppPage } from "../apps/page.ts";
import { type ClientServices, defineQuery } from "../cache.ts";
import type { ClientError } from "../errors.ts";
import { explain } from "../platform.ts";
import { request } from "../request.ts";

export const appsQuery = defineQuery(() => ({ load: request(appsApi, "GET") }));

export const appQuery = defineQuery((slug: string) => ({
  load: request(appApi, "GET", { params: { slug } }),
}));

const messageSchema = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ type: Schema.Literal("ready") }),
    Schema.Struct({
      type: Schema.Literal("call"),
      id: Schema.String,
      method: Schema.String,
      params: Schema.optionalKey(Schema.Unknown),
    }),
  ]),
);

const { sort, order, limit, filters } = listRowsSchema.fields;
const querySchema = Schema.Struct({
  entity: identifierSchema,
  // Strict, because an option with a typing error would otherwise give the wrong rows.
  options: withDefault(
    strictStruct({
      sort,
      order,
      limit,
      filters,
      columns: Schema.optionalKey(Schema.Array(identifierSchema).check(Schema.isMinLength(1))),
      beforeId: Schema.optionalKey(positiveIntSchema),
    }),
    {},
  ),
});

const queryRows = Effect.fnUntraced(function* ({ entity, options }: typeof querySchema.Type) {
  const { columns, beforeId, filters: values, ...rest } = options;
  return yield* request(rowsApi, "GET", {
    params: { entity },
    query: {
      ...rest,
      limit: String(rest.limit),
      filters: JSON.stringify(values),
      columns: columns?.join(","),
      beforeId: beforeId === undefined ? undefined : String(beforeId),
    },
  });
});

type Outcome = { type: "result"; value: unknown } | { type: "error"; message: string };

const fail = (message: string): Outcome => ({ type: "error", message });

const defineMethod =
  <Params>(
    schema: Schema.Decoder<Params>,
    run: (params: Params) => Effect.Effect<unknown, ClientError, ClientServices>,
  ) =>
  (input: unknown): Effect.Effect<Outcome, never, ClientServices> => {
    const params = Schema.decodeUnknownResult(schema)(input);
    return Result.isFailure(params)
      ? Effect.succeed(fail(describeIssues(params.failure.issue)))
      : explain(run(params.success)).pipe(
          Effect.match({
            onFailure: ({ message }) => fail(message),
            onSuccess: (value): Outcome => ({ type: "result", value }),
          }),
        );
  };

/** All that an app can reach. Each one is also a function of the binding library in its page. */
const methods = new Map([["query", defineMethod(querySchema, queryRows)]]);

/** What to send back to the page of an app, if anything. That page can send whatever it likes. */
export const answerAppMessage = Effect.fnUntraced(function* (data: unknown, source: string) {
  const message = parseOrNull(messageSchema, data);
  if (message === null) {
    return null;
  }
  if (message.type === "ready") {
    return JSON.stringify({ type: "document", html: composeAppPage(source) });
  }
  const { id, method, params } = message;
  const run = methods.get(method);
  const outcome = run ? yield* run(params) : fail(`Clanki has no "${method}" for apps`);
  return JSON.stringify({ ...outcome, id });
});
