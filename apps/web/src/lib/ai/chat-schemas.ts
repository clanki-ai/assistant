import type { MessagePart } from "@tanstack/ai-client";
import { z } from "zod";

const messagePartSchema: z.ZodType<MessagePart> = z.custom<MessagePart>(
  (value) => z.looseObject({ type: z.string() }).safeParse(value).success,
  "Invalid message part",
);

export const storedUiMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["system", "user", "assistant"]),
  parts: z.array(messagePartSchema),
  createdAt: z.union([z.string(), z.date()]).optional(),
});

export const storedUiMessagesSchema = z.array(storedUiMessageSchema);

export type StoredUiMessage = z.infer<typeof storedUiMessageSchema>;
