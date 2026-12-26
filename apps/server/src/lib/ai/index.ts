import {
  type AiProvider,
  createProvider,
  isProviderName,
  type ProviderName,
} from "@clanki/providers";

import { getConfig } from "#/config/index.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { ProviderNotFound } from "./errors.ts";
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
    throw new ProviderNotFound(name);
  }
  return name;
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
