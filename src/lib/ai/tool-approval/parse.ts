import { isApprovalToolName, toolApprovalModules } from "./modules.ts";
import type { ToolApprovalDetails } from "./types.ts";

export function parseToolApprovalDetails(toolName: string, input: unknown): ToolApprovalDetails {
  if (!isApprovalToolName(toolName)) {
    return { kind: "fallback" };
  }

  return toolApprovalModules[toolName].parse(input) ?? { kind: "fallback" };
}
