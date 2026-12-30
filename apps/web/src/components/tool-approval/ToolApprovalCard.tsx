import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { type Approvals, useApprovalView } from "@clanki/client/approvals";
import type { ApprovalView } from "@clanki/client/tool-approval/view";
import type { ToolCallPart } from "@clanki/contracts/chats/tool-calls";
import { AppIcon } from "#/components/apps/AppIcon.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

import {
  ApprovalBlocks,
  ApprovalWarning,
  Fold,
  InlineText,
  VisibleText,
} from "./ApprovalBlocks.tsx";

type ToolApprovalCardProps = { chatId: string; call: ToolCallPart; approvals: Approvals };

export function ToolApprovalCard({ chatId, call, approvals }: ToolApprovalCardProps) {
  const { decide, canDecide, getError } = approvals;
  const address = { chatId, callId: call.id };
  const { view, decision, error } = useApprovalView(call);

  if (view && decision !== null) {
    return <DecidedCall view={view} decision={decision} />;
  }

  const buttons = (
    <>
      <Button
        size="sm"
        variant={view?.isDestructive ? "destructive" : "default"}
        disabled={!canDecide || !view || error !== null}
        onClick={() => decide(address, "approve")}
      >
        {view?.approveLabel ?? "Approve"}
      </Button>
      {view && view.server !== null ? (
        <Button
          size="sm"
          variant="outline"
          disabled={!canDecide || error !== null}
          onClick={() => decide(address, "always")}
        >
          Always allow
        </Button>
      ) : null}
      <Button
        size="sm"
        variant="outline"
        disabled={!canDecide}
        onClick={() => decide(address, "deny")}
      >
        Deny
      </Button>
    </>
  );
  const failureAlert = (
    <ErrorAlert title="Could not send your decision" error={getError(address)} />
  );

  if (view && view.server !== null) {
    return (
      <ApprovalCard>
        <CardContent className="grid gap-x-4 gap-y-1.5 @md:grid-cols-[1fr_auto]">
          <p className="m-0 wrap-anywhere">
            <span className="font-medium">
              <VisibleText text={view.server} />:
            </span>{" "}
            <InlineText text={view.title} />
          </p>
          <Fold title="Details">
            <div className="min-w-0 @md:col-span-2 @md:row-start-3">
              <ApprovalBlocks steps={view.steps} blocks={view.blocks} />
            </div>
          </Fold>
          <div className="flex flex-col gap-3 empty:hidden @md:col-span-2">
            <Warnings warnings={view.warnings} />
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
        <CardTitle className="flex items-center gap-3 wrap-anywhere">
          {view?.icon ? <AppIcon icon={view.icon} /> : null}
          <span className="min-w-0">
            {view ? (
              <InlineText text={[...view.title, "?"]} />
            ) : (
              "Clanki wants to change an automation"
            )}
          </span>
        </CardTitle>
        {view && view.summary.length > 0 ? (
          <CardDescription className="text-foreground">
            <InlineText text={view.summary} />
          </CardDescription>
        ) : null}
      </CardHeader>

      <CardContent className="flex flex-col gap-3 empty:hidden">
        {view ? <WaitingContent view={view} /> : null}
        <ErrorAlert title="Could not load what this changes" error={error} />
        {failureAlert}
      </CardContent>

      <CardFooter className="gap-2">{buttons}</CardFooter>
    </ApprovalCard>
  );
}

function ApprovalCard({ children }: { children: ReactNode }) {
  return (
    <Card className="@container my-0.75 w-full gap-3 rounded-2xl [--card-spacing:--spacing(4)]">
      {children}
    </Card>
  );
}

const Warnings = ({ warnings }: Pick<ApprovalView, "warnings">) =>
  // oxlint-disable-next-line react/no-array-index-key -- two steps can read the same
  warnings.map((warning, index) => <ApprovalWarning key={index} text={warning} />);

function WaitingContent({ view }: { view: ApprovalView }) {
  if (!view.hasFoldedSteps) {
    return <ApprovalContent view={view} />;
  }
  return (
    <>
      <ApprovalBlocks steps={[]} blocks={view.blocks} />
      <Warnings warnings={view.warnings} />
      <Fold title="Details">
        <ApprovalBlocks steps={view.steps} blocks={[]} />
      </Fold>
    </>
  );
}

function ApprovalContent({ view }: { view: ApprovalView }) {
  return (
    <>
      <Warnings warnings={view.warnings} />
      {view.names.length > 0 ? (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {view.names.map((name, index) => (
            <li
              // oxlint-disable-next-line react/no-array-index-key -- two columns can read the same
              key={index}
              className="max-w-full rounded-md bg-muted px-2 py-1 text-sm wrap-anywhere text-foreground"
            >
              {name}
            </li>
          ))}
        </ul>
      ) : null}
      <ApprovalBlocks steps={view.steps} blocks={view.blocks} />
    </>
  );
}

function DecidedCall({ view, decision }: { view: ApprovalView; decision: string }) {
  return (
    <div className="flex w-full flex-col items-start gap-3 px-1 text-sm md:max-w-[90%] md:px-4">
      <Fold
        title={
          <>
            {decision}: <InlineText text={view.title} />
          </>
        }
      >
        <ApprovalContent view={view} />
      </Fold>
      {view.progress ? (
        <p role="status" className="m-0 animate-pulse text-muted-foreground">
          {view.progress}
        </p>
      ) : null}
      {view.openApp === null ? null : (
        <Link
          to="/apps/$slug"
          params={{ slug: view.openApp }}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          Open app
        </Link>
      )}
    </div>
  );
}
