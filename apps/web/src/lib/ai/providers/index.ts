import { createGrokProvider } from "./grok/index.ts";
import type { AiProvider } from "./types.ts";

type ProviderOptions = {
  /** Where a provider keeps its own sign-in. */
  dataDirectory: string;
};

/** Providers selectable with `AI_PROVIDER`, by name. */
const AI_PROVIDERS = new Map<string, (options: ProviderOptions) => AiProvider>([
  ["grok", createGrokProvider],
]);

export const AI_PROVIDER_NAMES = [...AI_PROVIDERS.keys()];

export function createAiProvider(name: string, options: ProviderOptions): AiProvider | undefined {
  return AI_PROVIDERS.get(name)?.(options);
}
