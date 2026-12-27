import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { type Approvals, useApprovalView } from "@clanki/client/approvals";
import type { ToolApprovalDetails } from "@clanki/contracts/chats/tool-approval/types";
import type { ApprovalView } from "@clanki/contracts/chats/tool-approval/view";
import type { ToolCallPart } from "@clanki/contracts/chats/types";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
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

import { ApprovalBlocks, ApprovalWarning, InlineText, VisibleText } from "./ApprovalBlocks.tsx";
import { ColumnList } from "./ColumnList.tsx";
import { CreateEntityApprovalDetailsView } from "./CreateEntityApprovalDetails.tsx";
import { CreateLinkApprovalDetailsView } from "./CreateLinkApprovalDetails.tsx";

type ToolApprovalCardProps = { call: ToolCallPart; approvals: Approvals };

export function ToolApprovalCard({ call, approvals }: ToolApprovalCardProps) {
  const { decide, canDecide, failure } = approvals;
  const { details, view, decision, error } = useApprovalView(call);

  if (view && decision !== null) {
    return <DecidedCall details={details} view={view} decision={decision} />;
  }

  return (
    <Card className="w-full md:max-w-[90%]">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm wrap-anywhere">
          {view ? <VisibleText text={`${view.title}?`} /> : "Clanki wants to change an automation"}
        </CardTitle>
        {view && view.summary.length > 0 ? (
          <CardDescription>
            <InlineText text={view.summary} />
          </CardDescription>
        ) : null}
      </CardHeader>

      <CardContent className="flex flex-col gap-3 pt-0 empty:hidden">
        {view ? <ApprovalContent details={details} view={view} /> : null}
        <ErrorAlert title="Could not load what this changes" error={error} />
        <ErrorAlert
          title="Could not send your decision"
          error={failure?.callId === call.id ? failure.error : null}
        />
      </CardContent>

      <CardFooter className="gap-2">
        <Button
          size="sm"
          variant={view?.isDestructive ? "destructive" : "default"}
          disabled={!canDecide || !view || error !== null}
          onClick={() => decide(call.id, true)}
        >
          {view?.isDestructive ? "Delete" : "Approve"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!canDecide}
          onClick={() => decide(call.id, false)}
        >
          Deny
        </Button>
      </CardFooter>
    </Card>
  );
}

type ContentProps = { details: ToolApprovalDetails; view: ApprovalView };

function ApprovalContent({ details, view }: ContentProps) {
  return (
    <>
      {view.warnings.map((warning) => (
        <ApprovalWarning key={warning} text={warning} />
      ))}
      {details.kind === "create_entity" ? (
        <CreateEntityApprovalDetailsView details={details} />
      ) : null}
      {details.kind === "modify_entity" ? (
        <div className="space-y-2">
          <ColumnList title="New columns" columns={details.addColumns} />
        </div>
      ) : null}
      {details.kind === "create_link" ? <CreateLinkApprovalDetailsView details={details} /> : null}
      <ApprovalBlocks steps={view.steps} blocks={view.blocks} />
    </>
  );
}

function DecidedCall({ details, view, decision }: ContentProps & { decision: string }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="flex w-full flex-col items-start gap-3 px-1 text-sm md:max-w-[90%] md:px-4">
      <button
        type="button"
        className="touch-target flex max-w-full items-center gap-1.5 text-left text-muted-foreground transition-colors hover:text-foreground"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        <span className="min-w-0 wrap-anywhere">
          {decision}: <VisibleText text={view.title} />
        </span>
        <ChevronDown
          className={cn("size-3.5 shrink-0 transition-transform", isOpen && "rotate-180")}
          aria-hidden
        />
      </button>
      {isOpen ? <ApprovalContent details={details} view={view} /> : null}
    </div>
  );
}
