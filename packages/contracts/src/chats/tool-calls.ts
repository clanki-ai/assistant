import * as Schema from "effect/Schema";

export const toolCallStateSchema = Schema.Literals([
  "waiting",
  "ready",
  "running",
  "finished",
  "failed",
  "denied",
  "cancelled",
]);

export const storedToolCallPartSchema = Schema.Struct({
  type: Schema.Literal("tool-call"),
  id: Schema.String,
});
/** Where a tool comes from that is not Clanki's own. */
export const toolOriginSchema = Schema.Struct({
  server: Schema.String,
  host: Schema.String,
  tool: Schema.String,
  /** What the server says that the tool does, cut to fit in a card. */
  description: Schema.optionalKey(Schema.String),
});
export const toolCallPartSchema = Schema.Struct({
  ...storedToolCallPartSchema.fields,
  name: Schema.String,
  origin: Schema.optionalKey(toolOriginSchema),
  /** Exactly what runs when the user approves the call. */
  input: Schema.Unknown,
  state: toolCallStateSchema,
});

export type ToolOrigin = typeof toolOriginSchema.Type;
export type ToolCallPart = typeof toolCallPartSchema.Type;
