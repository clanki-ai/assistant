import type { ReactNode } from "react";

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

import {
  ApprovalBlocks,
  ApprovalWarning,
  Fold,
  InlineText,
  VisibleText,
} from "./ApprovalBlocks.tsx";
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

  const buttons = (
    <>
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
    </>
  );
  const failureAlert = (
    <ErrorAlert
      title="Could not send your decision"
      error={failure?.callId === call.id ? failure.error : null}
    />
  );

  if (view && view.server !== null) {
    return (
      <ApprovalCard>
        <CardContent className="grid gap-x-4 gap-y-1.5 @md:grid-cols-[1fr_auto]">
          <p className="m-0 wrap-anywhere">
            <span className="font-medium">
              <VisibleText text={view.server} />:
            </span>{" "}
            <VisibleText text={view.title} />
          </p>
          <Fold title="Details">
            <div className="min-w-0 @md:col-span-2 @md:row-start-3">
              <ApprovalBlocks steps={view.steps} blocks={view.blocks} />
            </div>
          </Fold>
          <div className="flex flex-col gap-3 empty:hidden @md:col-span-2">
            {view.warnings.map((warning) => (
              <ApprovalWarning key={warning} text={warning} />
            ))}
            {failureAlert}
          </div>
          <div className="mt-1 flex items-start gap-2 @md:col-start-2 @md:row-span-2 @md:row-start-1 @md:mt-0">
            {buttons}
          </div>
        </CardContent>
      </ApprovalCard>
    );
  }

  return (
    <ApprovalCard>
      <CardHeader>
        <CardTitle className="text-sm wrap-anywhere">
          {view ? <VisibleText text={`${view.title}?`} /> : "Clanki wants to change an automation"}
        </CardTitle>
        {view && view.summary.length > 0 ? (
          <CardDescription>
            <InlineText text={view.summary} />
          </CardDescription>
        ) : null}
      </CardHeader>

      <CardContent className="flex flex-col gap-3 empty:hidden">
        {view ? <ApprovalContent details={details} view={view} /> : null}
        <ErrorAlert title="Could not load what this changes" error={error} />
        {failureAlert}
      </CardContent>

      <CardFooter className="gap-2">{buttons}</CardFooter>
    </ApprovalCard>
  );
}

function ApprovalCard({ children }: { children: ReactNode }) {
  return (
    <Card className="@container my-0.75 w-full gap-3 rounded-2xl [--card-spacing:--spacing(3.5)] md:max-w-[90%]">
      {children}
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
  return (
    <div className="flex w-full flex-col items-start gap-3 px-1 text-sm md:max-w-[90%] md:px-4">
      <Fold
        title={
          <>
            {decision}: <VisibleText text={view.title} />
          </>
        }
      >
        <ApprovalContent details={details} view={view} />
      </Fold>
    </div>
  );
}
