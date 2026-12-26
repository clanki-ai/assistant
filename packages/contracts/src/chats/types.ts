import * as Schema from "effect/Schema";

import { trimmed, withDefault } from "../schema.ts";
import {
  chatImageMimeTypeSchema,
  MAX_CHAT_IMAGE_BYTES,
  MAX_CHAT_IMAGES_PER_MESSAGE,
} from "./images.ts";

/** The states of `ToolCallState` in `@clanki/providers`. */
const toolCallStateSchema = Schema.Literals([
  "waiting",
  "ready",
  "running",
  "finished",
  "failed",
  "denied",
  "cancelled",
]);

const textTypeSchema = Schema.Literals(["text", "reasoning"]);
const textPartSchema = Schema.Struct({ type: textTypeSchema, text: Schema.String });
const imagePartSchema = Schema.Struct({ type: Schema.Literal("image"), id: Schema.String });
const storedToolCallPartSchema = Schema.Struct({
  type: Schema.Literal("tool-call"),
  id: Schema.String,
});
const toolCallPartSchema = Schema.Struct({
  ...storedToolCallPartSchema.fields,
  name: Schema.String,
  /** Exactly what runs when the user approves the call. */
  input: Schema.Unknown,
  state: toolCallStateSchema,
});

const chatPartSchema = Schema.Union([textPartSchema, imagePartSchema, toolCallPartSchema]);

/** How parts are stored. The rest of a tool call is in its own table. */
export const storedPartSchema = Schema.Union([
  textPartSchema,
  imagePartSchema,
  storedToolCallPartSchema,
]);

const messageErrorSchema = Schema.Struct({ code: Schema.String, message: Schema.String });

const chatMessageSchema = Schema.Struct({
  id: Schema.Finite,
  role: Schema.Literals(["user", "assistant"]),
  /** An answer is `running` until the turn ends. `stopped` was by the user. */
  status: Schema.Literals(["running", "done", "stopped", "failed"]),
  error: Schema.NullOr(messageErrorSchema),
  parts: Schema.Array(chatPartSchema),
});

export const chatSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** The name of the provider that has the conversation, also after the user chose another. */
  provider: Schema.String,
  messages: Schema.Array(chatMessageSchema),
});

export const chatSummarySchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** `waiting` means that a tool call needs the user's approval. */
  activity: Schema.Literals(["idle", "running", "waiting"]),
});

/** What happens in a running answer. */
const turnEventSchema = Schema.Union([
  Schema.Struct({ type: textTypeSchema, delta: Schema.String }),
  Schema.Struct({ type: Schema.Literal("tool-call"), call: toolCallPartSchema }),
  Schema.Struct({
    type: Schema.Literal("tool-state"),
    id: Schema.String,
    state: toolCallStateSchema,
  }),
  Schema.Struct({
    type: Schema.Literal("end"),
    status: Schema.Literals(["done", "stopped", "failed"]),
    error: Schema.NullOr(messageErrorSchema),
  }),
]);

/** The stream of a chat starts with the whole chat, and ends with `end` or an idle chat. */
export const chatStreamEventSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("chat"), chat: chatSchema }),
  ...turnEventSchema.members,
]);

const imageSchema = Schema.Struct({
  mimeType: chatImageMimeTypeSchema,
  data: Schema.String.check(
    Schema.isBase64(),
    Schema.isMaxLength(Math.ceil(MAX_CHAT_IMAGE_BYTES / 3) * 4),
  ),
});

export const userMessageSchema = Schema.Struct({
  text: trimmed({ maxLength: 100_000 }),
  images: withDefault(
    Schema.Array(imageSchema).check(Schema.isMaxLength(MAX_CHAT_IMAGES_PER_MESSAGE)),
    [],
  ),
}).check(
  Schema.makeFilter(
    ({ text, images }) => text.length > 0 || images.length > 0 || "The message is empty",
  ),
);

/** What runs is the recorded call, so there is no input here. */
export const toolCallDecisionSchema = Schema.Struct({ approved: Schema.Boolean });

export type ToolCallPart = typeof toolCallPartSchema.Type;
export type ChatPart = typeof chatPartSchema.Type;
export type StoredPart = typeof storedPartSchema.Type;
export type ChatMessage = typeof chatMessageSchema.Type;
export type Chat = typeof chatSchema.Type;
export type ChatSummary = typeof chatSummarySchema.Type;
export type TurnEvent = typeof turnEventSchema.Type;
export type ChatStreamEvent = typeof chatStreamEventSchema.Type;
export type UserMessageInput = typeof userMessageSchema.Type;
