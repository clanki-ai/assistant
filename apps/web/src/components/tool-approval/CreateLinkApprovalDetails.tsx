import { ArrowRight } from "lucide-react";

import type { CreateLinkApprovalDetails } from "@clanki/contracts/chats/tool-approval/types";

type CreateLinkApprovalDetailsProps = {
  details: CreateLinkApprovalDetails;
};

export function CreateLinkApprovalDetailsView({ details }: CreateLinkApprovalDetailsProps) {
  return (
    <div className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2 text-foreground">
        <span className="font-medium">{details.source}</span>
        <span className="text-muted-foreground">.</span>
        <span className="font-medium">{details.columnName}</span>
        <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
        <span className="font-medium">{details.target}</span>
        <span className="text-xs text-muted-foreground">
          ({details.required ? "required" : "optional"})
        </span>
      </div>
    </div>
  );
}
