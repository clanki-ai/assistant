import type { OwnToolName } from "@clanki/contracts/chats/tool-labels";
import { AppError } from "@clanki/contracts/errors";
import type { toToolInput } from "@clanki/contracts/tool-input";
import type { McpServerNotFound, McpToolNotFound } from "@clanki/mcp/errors";
import { type AgentTool, ToolFailed } from "@clanki/providers";
import * as Effect from "effect/Effect";

import { untilAborted } from "./until-aborted.ts";
import { runAgentTool } from "./run.ts";

class TurnOver extends AppError {
  readonly _tag = "TurnOver";

  constructor() {
    super("This was not done, because the answer was stopped.", "turn_over", 409);
  }
}

export type ServerTool = AgentTool & {
  /** Ends the approvals. Missing for a tool that always needs one, or never. */
  allowAlways?: Effect.Effect<unknown, McpServerNotFound | McpToolNotFound> | undefined;
};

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
    needsApproval?: AgentTool["needsApproval"];
    endsTurn?: AgentTool["endsTurn"];
    allowAlways?: ServerTool["allowAlways"];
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

/**
 * `prepare` turns the input into the plan that the user sees and approves, and only that runs. It
 * always asks, unless `needsApproval` decides by the plan.
 */
export function definePlannedTool<Input, Plan, R1, R2>({
  inputSchema,
  prepare,
  planSchema,
  needsApproval = true,
  run,
  ...tool
}: ToolName & {
  description: string;
  inputSchema: ToolInput<Input>;
  prepare: (input: Input) => Effect.Effect<Plan, AppError, R1>;
  planSchema: ToolInput<Plan>;
  needsApproval?: AgentTool["needsApproval"];
  run: (plan: Plan, turnEnd: AbortSignal) => Effect.Effect<unknown, AppError, R2>;
}) {
  const planned = defineTool({
    ...tool,
    inputSchema,
    run: (input: Input, turnEnd) => untilAborted(turnEnd, prepare(input), () => new TurnOver()),
  });
  const { execute } = defineTool({ ...tool, inputSchema: planSchema, run });
  return { ...planned, needsApproval, prepare: planned.execute, execute };
}
