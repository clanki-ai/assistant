import { createWorkersAiChat } from '@cloudflare/tanstack-ai/adapters/workers-ai'
import { env } from 'cloudflare:workers'

/** Default Workers AI chat model. Override per-request via the API body. */
export const DEFAULT_CHAT_MODEL =
  '@cf/meta/llama-4-scout-17b-16e-instruct' as const

export function getAi() {
  return env.AI
}

export function createChatAdapter(
  model: string = DEFAULT_CHAT_MODEL,
) {
  return createWorkersAiChat(model, { binding: getAi() })
}
