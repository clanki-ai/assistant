import { apiEvents, apiRequest } from "#/lib/api/client.ts";
import type { Session } from "#/lib/session.ts";
import { buildPath } from "@clanki/contracts/api/contract";
import {
  chatApi,
  chatEventsApi,
  chatImageApi,
  chatMessagesApi,
  chatsApi,
  chatStopApi,
  toolCallApi,
} from "@clanki/contracts/api/endpoints";
import { chatStreamEventSchema } from "@clanki/contracts/chats/types";

// Everything that the app asks the server about chats. It keeps nothing: that is up to the screens.

/** Stopping waits for the program of the AI provider to end. */
const STOP_TIMEOUT_MS = 30_000;

export const loadChats = (session: Session) => apiRequest(session, chatsApi, "GET");

export const loadChat = (session: Session, chatId: string, signal: AbortSignal) =>
  apiRequest(session, chatApi, "GET", { params: { chatId }, signal });

/** The running answer. Starts with the whole chat, and ends with the answer. */
export const followChat = (session: Session, chatId: string, signal: AbortSignal) =>
  apiEvents(session, buildPath(chatEventsApi.path, { chatId }), chatStreamEventSchema, signal);

/** Starts a chat when there is none yet. */
export const sendMessage = (session: Session, chatId: string | null, text: string) =>
  chatId === null
    ? apiRequest(session, chatsApi, "POST", { body: { text } })
    : apiRequest(session, chatMessagesApi, "POST", { params: { chatId }, body: { text } });

export const stopChat = (session: Session, chatId: string) =>
  apiRequest({ ...session, timeoutMs: STOP_TIMEOUT_MS }, chatStopApi, "POST", {
    params: { chatId },
  });

/** What runs is the call that the server recorded, so this sends no input. */
export const decideToolCall = (
  session: Session,
  chatId: string,
  callId: string,
  approved: boolean,
) => apiRequest(session, toolCallApi, "POST", { params: { chatId, callId }, body: { approved } });

/** What an image needs to load. The session goes only to the server that it is of. */
export const chatImageSource = ({ origin, token }: Session, chatId: string, imageId: string) => ({
  uri: `${origin}${buildPath(chatImageApi.path, { chatId, imageId })}`,
  headers: { authorization: `Bearer ${token}` },
});
