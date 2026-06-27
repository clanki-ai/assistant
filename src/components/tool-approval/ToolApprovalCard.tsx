import type { ApprovalToolCallPart } from "#/lib/ai/chat-tools.ts";
import {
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

import ToolApprovalDetails from "./ToolApprovalDetails.tsx";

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
        <ToolApprovalDetails part={part} />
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
