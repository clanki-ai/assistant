import type { AgentTool } from "./types.ts";

/** What the model may send, before defaults and conversions. */
export function toJsonSchema(schema: AgentTool["inputSchema"]): Record<string, unknown> {
  return schema["~standard"].jsonSchema.input({
    target: "draft-2020-12",
    // For Zod. Other libraries ignore it.
    libraryOptions: { unrepresentable: "any" },
  });
}
