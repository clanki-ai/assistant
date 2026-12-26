import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

import { trimmed, withDefault } from "../../schema.ts";

const maxMessagesSchema = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100_000 }));
/** As in the search box of Gmail. */
const querySchema = trimmed({ minLength: 1, maxLength: 500 });

const DEFAULT_MAX_MESSAGES = 50;

/** How much the first import takes. Kept in the settings of the integration. */
export const mailOptionsSchema = Schema.Struct({
  maxMessages: withDefault(maxMessagesSchema, DEFAULT_MAX_MESSAGES).pipe(
    Schema.catchDecoding(() => Effect.succeedSome(DEFAULT_MAX_MESSAGES)),
  ),
  query: Schema.optionalKey(querySchema).pipe(Schema.catchDecoding(() => Effect.succeedNone)),
});

/** What Zod 4 took for an address. */
const EMAIL =
  /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

export const connectMailboxSchema = Schema.Struct({
  type: Schema.Literal("gmail"),
  address: trimmed({ maxLength: 320 })
    .pipe(Schema.decode(SchemaTransformation.toLowerCase()))
    .check(
      Schema.isPattern(EMAIL, {
        message: "Enter your full email address, such as ada@gmail.com.",
      }),
    ),
  key: Schema.String.check(Schema.isMaxLength(200)),
  options: Schema.optionalKey(
    Schema.Struct({
      maxMessages: Schema.optionalKey(maxMessagesSchema),
      query: Schema.optionalKey(querySchema),
    }),
  ),
});

export type ConnectMailboxInput = typeof connectMailboxSchema.Type;
