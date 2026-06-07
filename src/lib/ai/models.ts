export const CHAT_MODELS = {
  kimiK26: "@cf/moonshotai/kimi-k2.6",
  gemma426b: "@cf/google/gemma-4-26b-a4b-it",
} as const;

export type ChatModelId = (typeof CHAT_MODELS)[keyof typeof CHAT_MODELS];

/** Default chat model — Kimi K2.6 is strongest for multi-turn tool calling. */
export const DEFAULT_CHAT_MODEL: ChatModelId = CHAT_MODELS.kimiK26;

export const CHAT_MODEL_OPTIONS = [
  {
    id: CHAT_MODELS.kimiK26,
    label: "Kimi K2.6",
    description: "Best tool calling and agent workflows",
  },
  {
    id: CHAT_MODELS.gemma426b,
    label: "Gemma 4 26B",
    description: "Efficient open model with function calling",
  },
] as const;

const ALLOWED_CHAT_MODELS = new Set<string>(Object.values(CHAT_MODELS));

export function resolveChatModel(forwardedProps: Record<string, unknown> | undefined): ChatModelId {
  const requested = forwardedProps?.model;
  if (typeof requested === "string" && ALLOWED_CHAT_MODELS.has(requested)) {
    return requested as ChatModelId;
  }

  return DEFAULT_CHAT_MODEL;
}

export function getChatModelLabel(model: ChatModelId) {
  return CHAT_MODEL_OPTIONS.find((option) => option.id === model)?.label ?? model;
}
