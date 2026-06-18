import { z } from "zod";

import type { GmailMessagePart } from "./body.ts";

export const gmailMessageHeaderSchema = z.object({
  name: z.string(),
  value: z.string(),
});

export const gmailMessageBodySchema = z.object({
  data: z.string().optional(),
  size: z.number().optional(),
});

export const gmailMessagePartSchema: z.ZodType<GmailMessagePart> = z.lazy(() =>
  z.object({
    mimeType: z.string().optional(),
    body: gmailMessageBodySchema.optional(),
    parts: z.array(gmailMessagePartSchema).optional(),
  }),
);

export const gmailMessageSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  snippet: z.string().optional(),
  internalDate: z.string().optional(),
  payload: z
    .object({
      mimeType: z.string().optional(),
      headers: z.array(gmailMessageHeaderSchema).optional(),
      body: gmailMessageBodySchema.optional(),
      parts: z.array(gmailMessagePartSchema).optional(),
    })
    .optional(),
});

export const gmailProfileSchema = z.object({
  emailAddress: z.string(),
  messagesTotal: z.number().optional().default(0),
  threadsTotal: z.number().optional().default(0),
  historyId: z.string().optional().default(""),
});

export const gmailWatchResponseSchema = z.object({
  historyId: z.string(),
  expiration: z.string(),
});

const gmailMessageRefSchema = z.object({
  id: z.string(),
  threadId: z.string(),
});

export const gmailListResponseSchema = z.object({
  messages: z.array(gmailMessageRefSchema).optional(),
  nextPageToken: z.string().optional(),
  resultSizeEstimate: z.number().optional(),
});

const gmailHistoryMessageEntrySchema = z.object({
  message: gmailMessageRefSchema,
});

export const gmailHistoryRecordSchema = z.object({
  id: z.string(),
  messages: z.array(gmailMessageRefSchema).optional(),
  messagesAdded: z.array(gmailHistoryMessageEntrySchema).optional(),
  messagesDeleted: z.array(gmailHistoryMessageEntrySchema).optional(),
});

export const gmailHistoryListResponseSchema = z.object({
  history: z.array(gmailHistoryRecordSchema).optional(),
  historyId: z.string().optional(),
  nextPageToken: z.string().optional(),
});

export const gmailPushPayloadSchema = z.object({
  emailAddress: z.string().trim().min(1),
  historyId: z.union([z.string(), z.number()]),
});

export const pubSubPushBodySchema = z.object({
  message: z
    .object({
      data: z.string().optional(),
      messageId: z.string().optional(),
      publishTime: z.string().optional(),
    })
    .optional(),
  subscription: z.string().optional(),
});

export const googleTokenSuccessSchema = z.object({
  access_token: z.string(),
  expires_in: z.number().optional(),
  token_type: z.string().optional(),
  scope: z.string().optional(),
});

export const googleTokenErrorSchema = z.object({
  error: z.string().optional(),
  error_description: z.string().optional(),
});

export type GmailMessage = z.infer<typeof gmailMessageSchema>;
export type GmailProfile = z.infer<typeof gmailProfileSchema>;
export type GmailWatchResponse = z.infer<typeof gmailWatchResponseSchema>;
export type GmailHistoryRecord = z.infer<typeof gmailHistoryRecordSchema>;
export type PubSubPushBody = z.infer<typeof pubSubPushBodySchema>;
export type GoogleTokenErrorPayload = z.infer<typeof googleTokenErrorSchema>;
