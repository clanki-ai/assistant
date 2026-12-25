import { getConfig } from "#/config/index.ts";
import { AI_PROVIDER_NAMES, createAiProvider } from "#/lib/ai/providers/index.ts";
import type { AiProvider, AiTextAdapter } from "#/lib/ai/providers/types.ts";
import { AI_NOT_CONFIGURED, AppError } from "#/lib/errors.ts";

function requireProvider(): AiProvider {
  const { ai, dataDir } = getConfig();
  const name = ai.provider;
  if (!name) {
    throw new AppError(
      "No AI provider is configured. Set AI_PROVIDER to use chat and AI automation steps.",
      AI_NOT_CONFIGURED,
      503,
    );
  }

  const provider = createAiProvider(name, { dataDirectory: dataDir });
  if (!provider) {
    throw new AppError(
      `No AI provider is configured: AI_PROVIDER is set to "${name}", which this version does not support. Choose from: ${AI_PROVIDER_NAMES.join(", ")}.`,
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
