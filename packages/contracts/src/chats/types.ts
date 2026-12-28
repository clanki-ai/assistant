import * as Schema from "effect/Schema";

import { modelChoiceSchema } from "../providers/model.ts";
import { nonEmptyStringSchema, trimmed, withDefault } from "../schema.ts";
import {
  chatImageMimeTypeSchema,
  MAX_CHAT_IMAGE_BYTES,
  MAX_CHAT_IMAGES_PER_MESSAGE,
} from "./images.ts";
import { questionPartSchema, questionReplySchema, questionsSchema } from "./questions.ts";
import { taskReportSchema } from "./tasks.ts";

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
const storedQuestionPartSchema = Schema.Struct({
  type: Schema.Literal("question"),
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
const toolCallPartSchema = Schema.Struct({
  ...storedToolCallPartSchema.fields,
  name: Schema.String,
  origin: Schema.optionalKey(toolOriginSchema),
  /** Exactly what runs when the user approves the call. */
  input: Schema.Unknown,
  state: toolCallStateSchema,
});

/** From this message on, another provider answers. */
const switchPartSchema = Schema.Struct({
  type: Schema.Literal("switch"),
  /** The name of the provider for the user. */
  to: Schema.String,
});

const chatPartSchema = Schema.Union([
  textPartSchema,
  imagePartSchema,
  toolCallPartSchema,
  questionPartSchema,
  taskReportSchema,
  switchPartSchema,
]);

export const storedPartSchema = Schema.Union([
  textPartSchema,
  imagePartSchema,
  storedToolCallPartSchema,
  storedQuestionPartSchema,
  taskReportSchema,
  switchPartSchema,
]);

const messageErrorSchema = Schema.Struct({
  code: Schema.String,
  message: Schema.String,
  /** Of a usage limit, when the vendor says it. */
  resetsAt: Schema.optionalKey(Schema.DateFromString),
});

const chatMessageSchema = Schema.Struct({
  id: Schema.Finite,
  /** `clanki` for what the user did not type: the brief of a task, and how tasks ended. */
  role: Schema.Literals(["user", "assistant", "clanki"]),
  /** `waiting` until the assistant is free to read it. */
  status: Schema.Literals(["waiting", "running", "done", "stopped", "failed"]),
  error: Schema.NullOr(messageErrorSchema),
  parts: Schema.Array(chatPartSchema),
});

export const chatSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** What answers the next message of the user. */
  provider: Schema.String,
  /** Null for the default of the provider. */
  model: Schema.NullOr(Schema.String),
  messages: Schema.Array(chatMessageSchema),
  /** The thread that started this chat as a task. Null for the thread itself. */
  parentId: Schema.NullOr(Schema.String),
});

/** The one chat that the user has with the assistant. Null until their first message. */
export const threadSchema = Schema.NullOr(
  Schema.Struct({
    id: Schema.String,
    activity: Schema.Literals(["idle", "running", "waiting", "asking"]),
  }),
);

const turnEventSchema = Schema.Union([
  Schema.Struct({ type: textTypeSchema, delta: Schema.String }),
  Schema.Struct({ type: Schema.Literal("tool-call"), call: toolCallPartSchema }),
  Schema.Struct({
    type: Schema.Literal("tool-state"),
    id: Schema.String,
    state: toolCallStateSchema,
  }),
  Schema.Struct({
    type: Schema.Literal("question"),
    id: Schema.String,
    questions: questionsSchema,
  }),
  Schema.Struct({
    type: Schema.Literal("question-answered"),
    id: Schema.String,
    reply: questionReplySchema,
  }),
  /** The user wrote something else, so the assistant goes on without the answer. */
  Schema.Struct({ type: Schema.Literal("question-left"), id: Schema.String }),
  Schema.Struct({
    type: Schema.Literal("end"),
    status: Schema.Literals(["done", "stopped", "failed"]),
    error: Schema.NullOr(messageErrorSchema),
  }),
]);

export const chatStreamEventSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("chat"), chat: chatSchema }),
  /** A message that waits until this answer has ended. */
  Schema.Struct({ type: Schema.Literal("message-added"), message: chatMessageSchema }),
  Schema.Struct({ type: Schema.Literal("message-removed"), id: Schema.Finite }),
  ...turnEventSchema.members,
]);

const imageSchema = Schema.Struct({
  mimeType: chatImageMimeTypeSchema,
  data: Schema.String.check(
    Schema.isBase64(),
    Schema.isMaxLength(Math.ceil(MAX_CHAT_IMAGE_BYTES / 3) * 4),
  ),
});

const userMessageFields = {
  text: trimmed({ maxLength: 100_000 }),
  images: withDefault(
    Schema.Array(imageSchema).check(Schema.isMaxLength(MAX_CHAT_IMAGES_PER_MESSAGE)),
    [],
  ),
};
const isNotEmpty = Schema.makeFilter(
  ({ text, images }: { text: string; images: readonly unknown[] }) =>
    text.length > 0 || images.length > 0 || "The message is empty",
);
export const userMessageSchema = Schema.Struct(userMessageFields).check(isNotEmpty);

export const threadMessageSchema = Schema.Struct({
  ...userMessageFields,
  /** For the first message, instead of the one in the settings. */
  modelChoice: Schema.optionalKey(modelChoiceSchema),
}).check(isNotEmpty);

export const updateChatSchema = Schema.Struct({
  provider: Schema.String,
  model: nonEmptyStringSchema,
});

/** What runs is the recorded call, so there is no input here. */
export const toolCallDecisionSchema = Schema.Struct({ approved: Schema.Boolean });

export type ToolOrigin = typeof toolOriginSchema.Type;
export type ToolCallPart = typeof toolCallPartSchema.Type;
export type ChatPart = typeof chatPartSchema.Type;
export type ChatMessage = typeof chatMessageSchema.Type;
export type Chat = typeof chatSchema.Type;
export type Thread = typeof threadSchema.Type;
export type TurnEvent = typeof turnEventSchema.Type;
export type ChatStreamEvent = typeof chatStreamEventSchema.Type;
export type ThreadMessageInput = typeof threadMessageSchema.Type;
export type UserMessageInput = typeof userMessageSchema.Type;
