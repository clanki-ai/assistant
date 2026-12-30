import * as Schema from "effect/Schema";

import { modelChoiceSchema } from "../providers/model.ts";
import { nonEmptyStringSchema, trimmed, withDefault } from "../schema.ts";
import { chatFileMimeTypeSchema, MAX_CHAT_FILE_BYTES, MAX_CHAT_FILE_NAME } from "./files.ts";
import {
  chatImageMimeTypeSchema,
  MAX_CHAT_IMAGE_BYTES,
  MAX_CHAT_ATTACHMENTS_PER_MESSAGE,
} from "./images.ts";
import { questionPartSchema, questionReplySchema, questionsSchema } from "./questions.ts";
import { taskReportSchema } from "./tasks.ts";
import { storedToolCallPartSchema, toolCallPartSchema, toolCallStateSchema } from "./tool-calls.ts";

const textTypeSchema = Schema.Literals(["text", "reasoning"]);
const textPartSchema = Schema.Struct({ type: textTypeSchema, text: Schema.String });
const imagePartSchema = Schema.Struct({ type: Schema.Literal("image"), id: Schema.String });
const filePartSchema = Schema.Struct({
  type: Schema.Literal("file"),
  id: Schema.String,
  name: Schema.String,
});
const storedQuestionPartSchema = Schema.Struct({
  type: Schema.Literal("question"),
  id: Schema.String,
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
  filePartSchema,
  toolCallPartSchema,
  questionPartSchema,
  taskReportSchema,
  switchPartSchema,
]);

export const storedPartSchema = Schema.Union([
  textPartSchema,
  imagePartSchema,
  filePartSchema,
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
  /** For an answer, when it began. Not from an older server, or in a chat that an older app saved. */
  createdAt: Schema.optionalKey(Schema.DateFromString),
});

export const chatSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** What answers the next message of the user. */
  provider: Schema.String,
  /** Null for the default of the provider. */
  model: Schema.NullOr(Schema.String),
  messages: Schema.Array(chatMessageSchema),
  /** Only when the app asked for a page. */
  hasOlder: Schema.optionalKey(Schema.Boolean),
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

const messageIdSchema = Schema.FiniteFromString.check(Schema.isInt());
const pageSizeSchema = Schema.FiniteFromString.check(
  Schema.isInt(),
  Schema.isBetween({ minimum: 1, maximum: 200 }),
);

/** All messages without `last`, for an app from before there were pages. */
export const latestMessagesQuerySchema = Schema.Struct({
  /** There can be more: a question that the user can still answer is always in it. */
  last: Schema.optionalKey(pageSizeSchema),
  /** The page then starts at this message at the latest. */
  from: Schema.optionalKey(messageIdSchema),
});

export const olderMessagesQuerySchema = Schema.Struct({
  before: messageIdSchema,
  last: pageSizeSchema,
});

export const messagePageSchema = Schema.Struct({
  messages: Schema.Array(chatMessageSchema),
  hasOlder: Schema.Boolean,
});

/** With `after`, the app has the messages up to that one, and gets only those that follow. */
export const newMessagesQuerySchema = Schema.Struct({
  after: Schema.optionalKey(messageIdSchema),
});

export const chatStreamEventSchema = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("chat"),
    chat: chatSchema,
    /** Only when messages are left out: those up to this one. */
    after: Schema.optionalKey(Schema.Finite),
  }),
  /** A message that waits until this answer has ended. */
  Schema.Struct({ type: Schema.Literal("message-added"), message: chatMessageSchema }),
  Schema.Struct({ type: Schema.Literal("message-removed"), id: Schema.Finite }),
  ...turnEventSchema.members,
]);

const base64Schema = (maxBytes: number) =>
  Schema.String.check(Schema.isBase64(), Schema.isMaxLength(Math.ceil(maxBytes / 3) * 4));
const imageSchema = Schema.Struct({
  mimeType: chatImageMimeTypeSchema,
  data: base64Schema(MAX_CHAT_IMAGE_BYTES),
});
const fileSchema = Schema.Struct({
  name: trimmed({ minLength: 1, maxLength: MAX_CHAT_FILE_NAME }),
  mimeType: chatFileMimeTypeSchema,
  data: base64Schema(MAX_CHAT_FILE_BYTES),
});

const userMessageFields = {
  text: trimmed({ maxLength: 100_000 }),
  images: withDefault(Schema.Array(imageSchema), []),
  files: withDefault(Schema.Array(fileSchema), []),
};
type Contents = { text: string; images: readonly unknown[]; files: readonly unknown[] };
const isNotEmpty = Schema.makeFilter(
  ({ text, images, files }: Contents) =>
    text.length > 0 || images.length + files.length > 0 || "The message is empty",
);
const hasRoom = Schema.makeFilter(
  ({ images, files }: Contents) =>
    images.length + files.length <= MAX_CHAT_ATTACHMENTS_PER_MESSAGE ||
    `A message can have ${MAX_CHAT_ATTACHMENTS_PER_MESSAGE} photos and files`,
);
export const userMessageSchema = Schema.Struct(userMessageFields).check(isNotEmpty, hasRoom);

export const threadMessageSchema = Schema.Struct({
  ...userMessageFields,
  /** For the first message, instead of the one in the settings. */
  modelChoice: Schema.optionalKey(modelChoiceSchema),
}).check(isNotEmpty, hasRoom);

export const updateChatSchema = Schema.Struct({
  provider: Schema.String,
  model: nonEmptyStringSchema,
});

/** What runs is the recorded call, so there is no input here. */
export const toolCallDecisionSchema = Schema.Struct({
  decision: Schema.Literals(["approve", "always", "deny"]),
});
/** `always` approves this call, and later calls of the same tool of a connected server. */
export type ToolCallDecision = (typeof toolCallDecisionSchema.Type)["decision"];

export type ChatPart = typeof chatPartSchema.Type;
export type ChatMessage = typeof chatMessageSchema.Type;
export type Chat = typeof chatSchema.Type;
export type Thread = typeof threadSchema.Type;
export type TurnEvent = typeof turnEventSchema.Type;
export type ChatStreamEvent = typeof chatStreamEventSchema.Type;
export type ThreadMessageInput = typeof threadMessageSchema.Type;
export type UserMessageInput = typeof userMessageSchema.Type;
