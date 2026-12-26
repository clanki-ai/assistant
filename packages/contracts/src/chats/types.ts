import { z } from "zod";

import {
  CHAT_IMAGE_MIME_TYPES,
  MAX_CHAT_IMAGE_BYTES,
  MAX_CHAT_IMAGES_PER_MESSAGE,
} from "./images.ts";

/** The states of `ToolCallState` in `@clanki/providers`. */
const toolCallStateSchema = z.enum([
  "waiting",
  "ready",
  "running",
  "finished",
  "failed",
  "denied",
  "cancelled",
]);

const textPartSchema = z.object({ type: z.enum(["text", "reasoning"]), text: z.string() });
const imagePartSchema = z.object({ type: z.literal("image"), id: z.string() });
const toolCallPartSchema = z.object({
  type: z.literal("tool-call"),
  id: z.string(),
  name: z.string(),
  /** Exactly what runs when the user approves the call. */
  input: z.unknown(),
  state: toolCallStateSchema,
});

const chatPartSchema = z.discriminatedUnion("type", [
  textPartSchema,
  imagePartSchema,
  toolCallPartSchema,
]);

/** How parts are stored. The rest of a tool call is in its own table. */
export const storedPartSchema = z.discriminatedUnion("type", [
  textPartSchema,
  imagePartSchema,
  toolCallPartSchema.pick({ type: true, id: true }),
]);

const messageErrorSchema = z.object({ code: z.string(), message: z.string() });

const chatMessageSchema = z.object({
  id: z.number(),
  role: z.enum(["user", "assistant"]),
  /** An answer is `running` until the turn ends. `stopped` was by the user. */
  status: z.enum(["running", "done", "stopped", "failed"]),
  error: messageErrorSchema.nullable(),
  parts: z.array(chatPartSchema),
});

export const chatSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** The name of the provider that has the conversation, also after the user chose another. */
  provider: z.string(),
  messages: z.array(chatMessageSchema),
});

export const chatSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  /** `waiting` means that a tool call needs the user's approval. */
  activity: z.enum(["idle", "running", "waiting"]),
});

/** What happens in a running answer. */
const turnEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.enum(["text", "reasoning"]), delta: z.string() }),
  z.object({ type: z.literal("tool-call"), call: toolCallPartSchema }),
  z.object({ type: z.literal("tool-state"), id: z.string(), state: toolCallStateSchema }),
  z.object({
    type: z.literal("end"),
    status: z.enum(["done", "stopped", "failed"]),
    error: messageErrorSchema.nullable(),
  }),
]);

/** The stream of a chat starts with the whole chat, and ends with `end` or an idle chat. */
export const chatStreamEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("chat"), chat: chatSchema }),
  ...turnEventSchema.options,
]);

export const userMessageSchema = z
  .object({
    text: z.string().trim().max(100_000),
    images: z
      .array(
        z.object({
          mimeType: z.enum(CHAT_IMAGE_MIME_TYPES),
          data: z.base64().max(Math.ceil(MAX_CHAT_IMAGE_BYTES / 3) * 4),
        }),
      )
      .max(MAX_CHAT_IMAGES_PER_MESSAGE)
      .default([]),
  })
  .refine(({ text, images }) => text.length > 0 || images.length > 0, "The message is empty");

/** What runs is the recorded call, so there is no input here. */
export const toolCallDecisionSchema = z.object({ approved: z.boolean() });

export type ToolCallPart = z.infer<typeof toolCallPartSchema>;
export type ChatPart = z.infer<typeof chatPartSchema>;
export type StoredPart = z.infer<typeof storedPartSchema>;
export type ChatMessage = z.infer<typeof chatMessageSchema>;
export type Chat = z.infer<typeof chatSchema>;
export type ChatSummary = z.infer<typeof chatSummarySchema>;
export type TurnEvent = z.infer<typeof turnEventSchema>;
export type ChatStreamEvent = z.infer<typeof chatStreamEventSchema>;
export type UserMessageInput = z.output<typeof userMessageSchema>;
