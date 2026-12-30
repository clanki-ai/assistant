import { join } from "node:path";

import { getProviderHome } from "@clanki/home";

import { createClaudeProvider } from "./claude/index.ts";
import { createGrokProvider } from "./grok/index.ts";
import { checkStatus } from "./status.ts";
import type { AiProvider } from "./types.ts";

export {
  type AiError,
  AnswerRefused,
  ContainmentBroken,
  OutcomeNotSaved,
  QuestionNotOpen,
  ToolFailed,
} from "./errors.ts";
export type { ToolCallStore } from "./tool-calls.ts";
export type {
  AgentSession,
  AgentTool,
  AiProvider,
  GenerateOptions,
  SessionEvent,
  UserMessage,
} from "./types.ts";

type ProviderOptions = {
  dataDirectory: string;
  clankiHome: string;
  claudeConfigDirectory: string | undefined;
  onError?: (error: unknown) => void;
};

const PROVIDERS = {
  claude: ({ dataDirectory, claudeConfigDirectory }) =>
    createClaudeProvider({
      dataDirectory: join(dataDirectory, "ai"),
      configDirectory: claudeConfigDirectory,
    }),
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
    status: checkStatus({ displayName, check: provider.status, onError: options.onError }),
  };
}
