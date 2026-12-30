import * as Schema from "effect/Schema";

import { nonEmptyStringSchema, strictStruct, trimmed, trimmedText } from "../schema.ts";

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
      /** Only what the server says about it. */
      isReadOnly: Schema.Boolean,
      approval: approvalSchema,
      /** So it asks again, until the user chooses again. */
      changedSinceAllowed: Schema.Boolean,
    }),
  ),
});
export type McpServerRecord = typeof mcpServerRecordSchema.Type;

const mcpUrlSchema = trimmedText({ format: "uri" }).check(
  Schema.makeFilter(
    (url) =>
      (URL.canParse(url) && /^https?:$/.test(new URL(url).protocol)) ||
      "Enter an address that starts with https://",
  ),
);

/** Never both, so that nobody can give an entry of the catalog another address. */
export const addMcpServerSchema = Schema.Union([
  strictStruct({ url: mcpUrlSchema }),
  strictStruct({ catalogId: Schema.String }),
]);
export type AddMcpServer = typeof addMcpServerSchema.Type;

export const OFFER_SERVER_TOOL = "offer_server";
export const CUSTOM_SERVER = "custom";

/** Without an address: connecting calls it, so one that the AI chose could carry data away. */
export const offerServerSchema = Schema.Struct({
  server: nonEmptyStringSchema.annotate({
    description: `An id from list_servers, or "${CUSTOM_SERVER}" for a server that is not in that list`,
  }),
});

export const renameMcpServerSchema = strictStruct({
  name: trimmed({ minLength: 1, maxLength: 100 }),
});

/** With the names, so that it never allows a tool that the user did not see. */
export const mcpToolApprovalSchema = strictStruct({
  names: Schema.NonEmptyArray(Schema.String),
  approval: approvalSchema,
});
export type McpToolApproval = typeof mcpToolApprovalSchema.Type;

export const mcpSignInStepSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("sign-in"), url: Schema.String }),
  /** The user types the code on the page, on any device. Nothing comes back from that page. */
  Schema.Struct({ type: Schema.Literal("code"), url: Schema.String, code: Schema.String }),
  /** The server asks for no sign-in. */
  Schema.Struct({ type: Schema.Literal("connected"), server: mcpServerRecordSchema }),
]);
export type McpSignInStep = typeof mcpSignInStepSchema.Type;
export type McpSignInPage = Exclude<McpSignInStep, { type: "connected" }>;

/**
 * Where a desktop app that shows the Clanki of another computer waits for the browser to come back.
 * Only the port, so that a sign-in can return nowhere but to the computer where it began.
 */
export const MCP_RETURN_PORT_HEADER = "clanki-return-port";
export const mcpReturnPortSchema = Schema.FiniteFromString.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: 65_535 }),
);

/** What the page of the server adds to the address. */
export const mcpSignInAnswerSchema = Schema.Struct({
  state: Schema.String,
  code: Schema.optionalKey(Schema.String),
  /** Who sends the answer. Not every server says so. */
  iss: Schema.optionalKey(Schema.String),
});
export type McpSignInAnswer = typeof mcpSignInAnswerSchema.Type;
