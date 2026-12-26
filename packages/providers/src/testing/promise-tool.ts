import * as Effect from "effect/Effect";

import { ToolFailed } from "../errors.ts";
import type { AgentTool } from "../types.ts";

/** A tool as a function that a test can mock. */
export type PromiseTool = (...args: Parameters<AgentTool["execute"]>) => Promise<unknown>;

export const toExecute =
  (tool: PromiseTool): AgentTool["execute"] =>
  (...args) =>
    Effect.tryPromise({
      try: () => tool(...args),
      catch: (cause) => new ToolFailed(cause instanceof Error ? cause.message : "", { cause }),
    });
