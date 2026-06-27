import { createWorkersAiChat } from "@cloudflare/tanstack-ai/adapters/workers-ai";
import { env } from "cloudflare:workers";

import {
  AUTOMATION_MODEL,
  CHAT_MODEL,
  type AutomationModelId,
  type ChatModelId,
} from "./models.ts";

export {
  AUTOMATION_MODEL,
  CHAT_MODEL,
  type AutomationModelId,
  type ChatModelId,
} from "./models.ts";

export function getAi() {
  return env.AI;
}

export function createChatAdapter(model: ChatModelId = CHAT_MODEL) {
  return createWorkersAiChat(model, { binding: getAi() });
}

export function createAutomationAdapter(model: AutomationModelId = AUTOMATION_MODEL) {
  return createWorkersAiChat(model, { binding: getAi() });
}
