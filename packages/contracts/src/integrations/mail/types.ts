import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

import { trimmed } from "../../schema.ts";

/** What Zod 4 took for an address. */
const EMAIL =
  /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

export const emailAddress = (example: string) =>
  trimmed({ maxLength: 320 })
    .pipe(Schema.decode(SchemaTransformation.toLowerCase()))
    .check(
      Schema.isPattern(EMAIL, { message: `Enter your full email address, such as ${example}.` }),
    );

export const connectMailboxSchema = Schema.Struct({
  type: Schema.Literal("gmail"),
  address: emailAddress("ada@gmail.com"),
  key: Schema.String.check(Schema.isMaxLength(200)),
});

export type ConnectMailboxInput = typeof connectMailboxSchema.Type;
