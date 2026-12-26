import { getToolApprovalDescription } from "@clanki/contracts/chats/tool-approval/description";
import { parseToolApprovalDetails } from "@clanki/contracts/chats/tool-approval/parse";
import { getToolApprovalTitle } from "@clanki/contracts/chats/tool-approval/title";
import type { ToolCallPart } from "@clanki/contracts/chats/types";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { CreateEntityApprovalDetailsView } from "./CreateEntityApprovalDetails.tsx";
import { CreateLinkApprovalDetailsView } from "./CreateLinkApprovalDetails.tsx";
import { ModifyEntityApprovalDetailsView } from "./ModifyEntityApprovalDetails.tsx";

type ToolApprovalCardProps = {
  call: ToolCallPart;
  disabled: boolean;
  onDecide: (approved: boolean) => void;
};

export function ToolApprovalCard({ call, disabled, onDecide }: ToolApprovalCardProps) {
  const details = parseToolApprovalDetails(call.name, call.input);
  const title = getToolApprovalTitle(call.name, details);
  const description = getToolApprovalDescription(details);

  return (
    <Card className="w-full md:max-w-[90%]">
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
            {JSON.stringify(details.input, null, 2)}
          </pre>
        ) : null}

        {details.kind === "fallback" ? (
          <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-3 text-[11px] text-muted-foreground">
            {JSON.stringify(call.input, null, 2)}
          </pre>
        ) : null}
      </CardContent>

      <CardFooter className="gap-2">
        <Button type="button" size="sm" disabled={disabled} onClick={() => onDecide(true)}>
          Approve
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => onDecide(false)}
        >
          Deny
        </Button>
      </CardFooter>
    </Card>
  );
}
