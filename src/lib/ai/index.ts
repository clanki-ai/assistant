import type { AnyTextAdapter } from "@tanstack/ai";

import { getConfig } from "#/config/index.ts";
import { AppError } from "#/lib/errors.ts";

export const AI_NOT_CONFIGURED = "ai_not_configured";

/** Any TanStack AI text adapter, with the model it was created for. */
export type AiTextAdapter = Omit<AnyTextAdapter, "model"> & { model: string };

export type AiProvider = {
  /** Used when the config names no model. */
  defaultModels: { chat: string; automation: string };
  createTextAdapter: (model: string) => AiTextAdapter;
};

/** Providers selectable with `AI_PROVIDER`, by name. */
const AI_PROVIDERS = new Map<string, AiProvider>();

function requireProvider(): AiProvider {
  const { provider: name } = getConfig().ai;
  if (!name) {
    throw new AppError(
      "No AI provider is configured. Set AI_PROVIDER to use chat and AI automation steps.",
      AI_NOT_CONFIGURED,
      503,
    );
  }

  const provider = AI_PROVIDERS.get(name);
  if (!provider) {
    throw new AppError(
      `No AI provider is configured: AI_PROVIDER is set to "${name}", which this version does not support.`,
      AI_NOT_CONFIGURED,
      503,
    );
  }

  return provider;
}

export function createChatAdapter(): AiTextAdapter {
  const provider = requireProvider();
  return provider.createTextAdapter(getConfig().ai.chatModel ?? provider.defaultModels.chat);
}

export function createAutomationAdapter(): AiTextAdapter {
  const provider = requireProvider();
  return provider.createTextAdapter(
    getConfig().ai.automationModel ?? provider.defaultModels.automation,
  );
}
