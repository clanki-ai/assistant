import {
  AiError,
  type AiErrorCode,
  type AiProvider,
  createProvider,
  isProviderName,
  type ProviderName,
} from "@clanki/providers";

import { getConfig } from "#/config/index.ts";
import type { GenerateStructured } from "@clanki/engine/automations/executor";
import { AI_NOT_CONFIGURED, AiPermanentError, AppError } from "@clanki/contracts/errors";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { type AiPurpose, loadAiSettings } from "./settings.ts";

export function getProvider(name: ProviderName): AiProvider {
  const { dataDir, clankiHome } = getConfig();
  return createProvider(name, {
    dataDirectory: dataDir,
    clankiHome,
    onError: (error) => captureUnexpectedError(error, { source: "ai_provider", provider: name }),
  });
}

export function requireProviderName(name: string): ProviderName {
  if (!isProviderName(name)) {
    throw new AppError(`Unknown AI provider "${name}"`, "provider_not_found", 404);
  }
  return name;
}

/** The provider that the user chose in the settings. */
export async function requireChosenProvider(): Promise<ProviderName> {
  const { provider } = await loadAiSettings();
  if (!provider) {
    throw new AppError(
      "No AI provider is configured. Choose one in the settings, under Providers.",
      AI_NOT_CONFIGURED,
      503,
    );
  }
  return provider;
}

/** The model that the user chose, in the form that `openSession()` and `generate()` take. */
export async function getModelOption(
  provider: ProviderName,
  purpose: AiPurpose,
): Promise<{ model?: string }> {
  const { models } = await loadAiSettings();
  const model = models[provider]?.[purpose];
  return model ? { model } : {};
}

const PERMANENT_ERRORS: ReadonlySet<AiErrorCode> = new Set([
  "sign-in-required",
  "unavailable",
  "containment",
]);

export const generateStructured: GenerateStructured = async (options) => {
  const name = await requireChosenProvider();
  const model = await getModelOption(name, "automation");
  try {
    return await getProvider(name).generate({ ...options, ...model });
  } catch (error) {
    if (error instanceof AiError && PERMANENT_ERRORS.has(error.code)) {
      throw new AiPermanentError(error.message, { cause: error });
    }
    captureUnexpectedError(error, { source: "ai_step", provider: name });
    throw error;
  }
};
