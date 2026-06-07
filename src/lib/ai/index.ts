import { createWorkersAiChat } from "@cloudflare/tanstack-ai/adapters/workers-ai";
import { env } from "cloudflare:workers";

import { DEFAULT_CHAT_MODEL, type ChatModelId } from "./models.ts";

export {
  CHAT_MODEL_OPTIONS,
  CHAT_MODELS,
  DEFAULT_CHAT_MODEL,
  getChatModelLabel,
  resolveChatModel,
  type ChatModelId,
} from "./models.ts";

export function getAi() {
  return env.AI;
}

export function createChatAdapter(model: ChatModelId = DEFAULT_CHAT_MODEL) {
  return createWorkersAiChat(model, { binding: getAi() });
}
