import * as Schema from "effect/Schema";

import { strictStruct, trimmed, urlSchema } from "../schema.ts";

/** Whether the assistant asks before each call. */
const approvalSchema = Schema.Literals(["ask", "allow"]);

export const mcpServerRecordSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  host: Schema.String,
  /** Null for a server whose address the user typed. */
  catalogId: Schema.NullOr(Schema.String),
  /** `expired` needs a new sign-in. */
  status: Schema.Literals(["connected", "expired", "error"]),
  lastError: Schema.NullOr(Schema.String),
  tools: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      description: Schema.NullOr(Schema.String),
      approval: approvalSchema,
      /** So it asks again, until the user chooses again. */
      changedSinceAllowed: Schema.Boolean,
    }),
  ),
});
export type McpServerRecord = typeof mcpServerRecordSchema.Type;

const mcpUrlSchema = urlSchema.check(
  Schema.makeFilter(
    (url) =>
      /^https?:$/.test(new URL(url).protocol) || "Enter an address that starts with https://",
  ),
);

/** Never both, so that nobody can give an entry of the catalog another address. */
export const addMcpServerSchema = Schema.Union([
  strictStruct({ url: mcpUrlSchema }),
  strictStruct({ catalogId: Schema.String }),
]);
export type AddMcpServer = typeof addMcpServerSchema.Type;

export const renameMcpServerSchema = strictStruct({
  name: trimmed({ minLength: 1, maxLength: 100 }),
});

export const mcpToolApprovalSchema = strictStruct({
  name: Schema.String,
  approval: approvalSchema,
});
export type McpToolApproval = typeof mcpToolApprovalSchema.Type;

export const mcpSignInStepSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("sign-in"), url: Schema.String }),
  /** The server asks for no sign-in. */
  Schema.Struct({ type: Schema.Literal("connected"), server: mcpServerRecordSchema }),
]);
export type McpSignInStep = typeof mcpSignInStepSchema.Type;

/** What the page of the server adds to the address. */
export const mcpSignInAnswerSchema = Schema.Struct({
  state: Schema.String,
  code: Schema.optionalKey(Schema.String),
});
