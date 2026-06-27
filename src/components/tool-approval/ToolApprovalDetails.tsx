import type { ApprovalToolCallPart } from "#/lib/ai/chat-tools.ts";
import {
  formatApprovalPayload,
  toolApprovalDetailsFromPart,
} from "#/lib/ai/tool-approval/index.ts";

import CreateEntityApprovalDetailsView from "./CreateEntityApprovalDetails.tsx";
import CreateLinkApprovalDetailsView from "./CreateLinkApprovalDetails.tsx";
import ModifyEntityApprovalDetailsView from "./ModifyEntityApprovalDetails.tsx";

type ToolApprovalDetailsProps = {
  part: ApprovalToolCallPart;
};

export default function ToolApprovalDetails({ part }: ToolApprovalDetailsProps) {
  const details = toolApprovalDetailsFromPart(part);

  if (details.kind === "create_entity") {
    return <CreateEntityApprovalDetailsView details={details} />;
  }

  if (details.kind === "modify_entity") {
    return <ModifyEntityApprovalDetailsView details={details} />;
  }

  if (details.kind === "create_link") {
    return <CreateLinkApprovalDetailsView details={details} />;
  }

  if (
    details.kind === "create_automation" ||
    details.kind === "update_automation" ||
    details.kind === "delete_automation"
  ) {
    return (
      <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-3 text-[11px] text-muted-foreground">
        {formatApprovalPayload(details.input)}
      </pre>
    );
  }

  if (part.input) {
    return (
      <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-3 text-[11px] text-muted-foreground">
        {formatApprovalPayload(part.input)}
      </pre>
    );
  }

  return null;
}
