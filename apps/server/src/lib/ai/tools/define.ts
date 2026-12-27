import type { OwnToolName } from "@clanki/contracts/chats/tool-labels";
import type { AppError } from "@clanki/contracts/errors";
import type { toToolInput } from "@clanki/contracts/tool-input";
import { type AgentTool, ToolFailed } from "@clanki/providers";
import * as Effect from "effect/Effect";

import { runAgentTool } from "./run.ts";

type ToolInput<Input> = {
  "~standard": Omit<ReturnType<typeof toToolInput<Input>>["~standard"], "jsonSchema"> &
    Pick<AgentTool["inputSchema"]["~standard"], "jsonSchema">;
};

/** The steps in a chat show a label for each tool of Clanki itself, so it must have one. */
type ToolName =
  | { name: OwnToolName; origin?: never }
  | { name: string; origin: NonNullable<AgentTool["origin"]> };

export function defineTool<Input, R>(
  definition: ToolName & {
    description: string;
    inputSchema: ToolInput<Input>;
    needsApproval?: boolean;
    /** Goes on after the turn has ended, unless it looks at `turnEnd`. */
    run: (
      input: Input,
      turnEnd: AbortSignal,
      callId: string,
    ) => Effect.Effect<unknown, AppError, R>;
  },
) {
  const { run, needsApproval = false, ...tool } = definition;
  return {
    ...tool,
    needsApproval,
    execute: Effect.fnUntraced(function* (input: unknown, turnEnd: AbortSignal, callId: string) {
      // The check can pause. A promise that is not awaited has no `issues`, so it would allow all.
      const result = tool.inputSchema["~standard"].validate(input);
      const parsed = result instanceof Promise ? yield* Effect.promise(() => result) : result;
      if (parsed.issues) {
        return yield* Effect.fail(
          new ToolFailed(`${tool.name} got input that does not match its schema`),
        );
      }
      return yield* runAgentTool(run(parsed.value, turnEnd, callId));
    }),
  };
}
