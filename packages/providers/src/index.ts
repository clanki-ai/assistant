import { join } from "node:path";

import { createClaudeProvider } from "./claude/index.ts";
import { createGrokProvider } from "./grok/index.ts";
import { getProviderHome } from "./home.ts";
import type { AiProvider } from "./types.ts";

export { AiError, type AiErrorCode } from "./errors.ts";
export { getClankiHome } from "./home.ts";
export {
  MemoryToolCallStore,
  type ToolCallKey,
  type ToolCallRecord,
  type ToolCallState,
  type ToolCallStore,
} from "./tool-calls.ts";
export type * from "./types.ts";

type ProviderOptions = {
  /** Holds conversations. Belongs to one installation or checkout. */
  dataDirectory: string;
  /** Holds sign-ins, for every installation of this user. See `getClankiHome()`. */
  clankiHome: string;
  /** Used for Claude instead of the account that Claude Code is signed in to. */
  anthropicApiKey?: string;
};

const PROVIDERS = {
  claude: ({ dataDirectory, anthropicApiKey }) =>
    createClaudeProvider({
      dataDirectory: join(dataDirectory, "ai"),
      ...(anthropicApiKey ? { apiKey: anthropicApiKey } : {}),
    }),
  grok: ({ dataDirectory, clankiHome }) =>
    createGrokProvider({
      dataDirectory: join(dataDirectory, "ai"),
      signInDirectory: getProviderHome("grok", clankiHome),
    }),
} satisfies Record<string, (options: ProviderOptions) => AiProvider>;

export type ProviderName = keyof typeof PROVIDERS;

export const PROVIDER_NAMES = Object.keys(PROVIDERS);

export function isProviderName(name: string): name is ProviderName {
  return Object.hasOwn(PROVIDERS, name);
}

export function createProvider(name: ProviderName, options: ProviderOptions): AiProvider {
  return PROVIDERS[name](options);
}
