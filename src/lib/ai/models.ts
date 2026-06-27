/** Kimi K2.6 — best tool calling for the interactive chat agent. */
export const CHAT_MODEL = "@cf/moonshotai/kimi-k2.6" as const;

/**
 * Llama 3.3 70B — structured extraction for automation run_agent steps.
 * Kimi does not support Workers AI JSON Mode, which structuredOutput requires.
 */
export const AUTOMATION_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast" as const;

export type ChatModelId = typeof CHAT_MODEL;
export type AutomationModelId = typeof AUTOMATION_MODEL;
