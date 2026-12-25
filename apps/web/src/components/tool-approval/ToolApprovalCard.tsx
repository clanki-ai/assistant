import type { ApprovalToolCallPart } from "#/lib/ai/chat-tools.ts";
import {
  formatApprovalPayload,
  getToolApprovalDescription,
  getToolApprovalTitle,
  toolApprovalDetailsFromPart,
} from "#/lib/ai/tool-approval/index.ts";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

import CreateEntityApprovalDetailsView from "./CreateEntityApprovalDetails.tsx";
import CreateLinkApprovalDetailsView from "./CreateLinkApprovalDetails.tsx";
import ModifyEntityApprovalDetailsView from "./ModifyEntityApprovalDetails.tsx";

type ToolApprovalCardProps = {
  part: ApprovalToolCallPart;
  onApprove: (args: { id: string; approved: boolean }) => void;
  className?: string;
};

export default function ToolApprovalCard({ part, onApprove, className }: ToolApprovalCardProps) {
  const details = toolApprovalDetailsFromPart(part);
  const title = getToolApprovalTitle(part.name, details);
  const description = getToolApprovalDescription(details);
  const approvalId = part.approval?.id;
  if (!approvalId) {
    return null;
  }

  return (
    <Card className={cn("w-full max-w-[90%]", className)}>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>

      <CardContent className="space-y-3 pt-0">
        {details.kind === "create_entity" ? (
          <CreateEntityApprovalDetailsView details={details} />
        ) : null}

        {details.kind === "modify_entity" ? (
          <ModifyEntityApprovalDetailsView details={details} />
        ) : null}

        {details.kind === "create_link" ? (
          <CreateLinkApprovalDetailsView details={details} />
        ) : null}

        {details.kind === "create_automation" ||
        details.kind === "update_automation" ||
        details.kind === "delete_automation" ? (
          <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-3 text-[11px] text-muted-foreground">
            {formatApprovalPayload(details.input)}
          </pre>
        ) : null}

        {details.kind === "fallback" && part.input ? (
          <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-3 text-[11px] text-muted-foreground">
            {formatApprovalPayload(part.input)}
          </pre>
        ) : null}
      </CardContent>

      <CardFooter className="gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => {
            onApprove({ id: approvalId, approved: true });
          }}
        >
          Approve
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            onApprove({ id: approvalId, approved: false });
          }}
        >
          Deny
        </Button>
      </CardFooter>
    </Card>
  );
}
