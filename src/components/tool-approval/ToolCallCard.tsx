import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { formatToolLabel } from "#/lib/ai/chat-reasoning.ts";
import type { ChatToolCallPart } from "#/lib/ai/chat-tools.ts";
import { formatApprovalPayload } from "#/lib/ai/tool-approval/index.ts";
import {
  getToolCallDisplayStatus,
  getToolCallStatusLabel,
  type ToolCallDisplayStatus,
} from "#/lib/ai/tool-call-status.ts";
import { cn } from "@/lib/utils";

type ToolCallCardProps = {
  part: ChatToolCallPart;
  className?: string;
};

const statusSuffixClassName: Record<ToolCallDisplayStatus, string> = {
  done: "text-muted-foreground",
  denied: "text-muted-foreground",
  error: "text-destructive/80",
  running: "text-muted-foreground",
};

export default function ToolCallCard({ part, className }: ToolCallCardProps) {
  const [expanded, setExpanded] = useState(false);

  const status = getToolCallDisplayStatus(part);
  const statusLabel = getToolCallStatusLabel(status).toLowerCase();
  const hasOutput = part.output !== undefined;
  const hasInput = part.input !== undefined;
  const hasDetails = hasOutput || hasInput;

  const label = (
    <span className="min-w-0 truncate">
      {formatToolLabel(part.name)}
      <span aria-hidden> · </span>
      <span className={statusSuffixClassName[status]}>
        {status === "running" ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="size-1 animate-pulse rounded-full bg-current" aria-hidden />
            {statusLabel}
          </span>
        ) : (
          statusLabel
        )}
      </span>
    </span>
  );

  return (
    <section
      className={cn("w-full max-w-[90%] text-xs leading-relaxed text-muted-foreground", className)}
      aria-label={`Tool call: ${formatToolLabel(part.name)}`}
    >
      <div className="flex items-start gap-1">
        {hasDetails ? (
          <button
            type="button"
            className="mt-0.5 shrink-0 rounded-sm p-0.5 text-muted-foreground/70 transition-colors hover:text-muted-foreground"
            aria-expanded={expanded}
            aria-label={expanded ? "Collapse tool call details" : "Expand tool call details"}
            onClick={() => setExpanded((current) => !current)}
          >
            <ChevronDown
              className={cn("size-3.5 transition-transform", expanded ? "rotate-180" : "rotate-0")}
              aria-hidden
            />
          </button>
        ) : (
          <span
            className="mt-1.5 size-1 shrink-0 rounded-full bg-muted-foreground/40"
            aria-hidden
          />
        )}

        {expanded && hasDetails ? (
          <div className="min-w-0 flex-1 space-y-2 pb-1">
            <p className="m-0">{label}</p>

            {hasInput ? (
              <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-muted-foreground">
                {formatApprovalPayload(part.input)}
              </pre>
            ) : null}

            {hasOutput ? (
              <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-muted-foreground">
                {formatApprovalPayload(part.output)}
              </pre>
            ) : null}
          </div>
        ) : (
          <button
            type="button"
            className={cn(
              "min-w-0 flex-1 py-0.5 text-left transition-colors",
              hasDetails ? "text-muted-foreground hover:text-foreground/70" : "cursor-default",
            )}
            aria-expanded={hasDetails ? expanded : undefined}
            disabled={!hasDetails}
            onClick={() => {
              if (hasDetails) {
                setExpanded(true);
              }
            }}
          >
            {label}
          </button>
        )}
      </div>
    </section>
  );
}
