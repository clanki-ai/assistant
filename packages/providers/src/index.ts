import { join } from "node:path";

import { getProviderHome } from "@clanki/home";

import { createClaudeProvider } from "./claude/index.ts";
import { createGrokProvider } from "./grok/index.ts";
import { toAiError } from "./errors.ts";
import { checkStatus } from "./status.ts";
import type { AiProvider } from "./types.ts";

export { AiError, type AiErrorCode } from "./errors.ts";
export {
  MemoryToolCallStore,
  type ToolCallKey,
  type ToolCallRecord,
  type ToolCallState,
  type ToolCallStore,
} from "./tool-calls.ts";
export type {
  AgentSession,
  AgentTool,
  AiProvider,
  GenerateOptions,
  ImageType,
  ProviderModel,
  SessionEvent,
  SessionOptions,
  SignInOptions,
  ToolOutcome,
  UserMessage,
} from "./types.ts";

type ProviderOptions = {
  /** Holds conversations. Belongs to one installation or checkout. */
  dataDirectory: string;
  /** Holds sign-ins, for every installation of this user. See `getClankiHome()` in `@clanki/home`. */
  clankiHome: string;
  /** Receives errors that `status()` does not pass on. Other calls keep them in `cause`. */
  onError?: (error: unknown) => void;
};

const PROVIDERS = {
  claude: ({ dataDirectory }) => createClaudeProvider({ dataDirectory: join(dataDirectory, "ai") }),
  grok: ({ dataDirectory, clankiHome }) =>
    createGrokProvider({
      dataDirectory: join(dataDirectory, "ai"),
      signInDirectory: getProviderHome("grok", clankiHome),
    }),
} satisfies Record<string, (options: ProviderOptions) => AiProvider>;

export type ProviderName = keyof typeof PROVIDERS;

export const PROVIDER_NAMES = Object.keys(PROVIDERS).filter((name) => isProviderName(name));

export function isProviderName(name: string): name is ProviderName {
  return Object.hasOwn(PROVIDERS, name);
}

export function createProvider(name: ProviderName, options: ProviderOptions): AiProvider {
  const provider = PROVIDERS[name](options);
  const { displayName } = provider;
  return {
    ...provider,
    generate: (request) =>
      provider.generate(request).catch((error: unknown) => {
        // A caller that stopped it knows why.
        request.signal?.throwIfAborted();
        throw toAiError(error);
      }),
    status: () =>
      checkStatus({ displayName, check: () => provider.status(), onError: options.onError }),
  };
}
