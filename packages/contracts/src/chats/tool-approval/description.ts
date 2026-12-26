import type { ToolApprovalDetails } from "./types.ts";

export function getToolApprovalDescription(details: ToolApprovalDetails) {
  switch (details.kind) {
    case "create_entity":
      return "Adds a new table. Each row gets its own id.";
    case "modify_entity":
      return "Adds new columns to an existing entity table.";
    case "create_link":
      return `Adds a foreign-key column “${details.columnName}” pointing to “${details.target}”.`;
    case "create_automation": {
      const { steps, trigger } = details.input.definition;
      return `${steps.length} step${steps.length === 1 ? "" : "s"} on ${trigger.entity} (${trigger.type.replaceAll(".", " ")})`;
    }
    case "update_automation": {
      const changes = Object.keys(details.input).filter((field) => field !== "id");
      return `Changes: ${changes.join(", ")}`;
    }
    case "delete_automation":
      return "This permanently removes the automation and cannot be undone.";
    case "fallback":
      return null;
  }
}
