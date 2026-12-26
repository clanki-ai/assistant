import { ChevronDown } from "lucide-react";

import { ThinkingIndicator } from "#/components/chat/ThinkingIndicator.tsx";
import {
  type AssistantActivity,
  formatToolLabel,
  getActivityLabel,
  isActiveToolCall,
} from "#/lib/chats/activity.ts";
import type { ToolCallPart } from "@clanki/contracts/chats/types";
import { cn } from "@/lib/utils";

type ReasoningPanelProps = {
  activity: AssistantActivity;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  className?: string;
};

export function ReasoningPanel({
  activity: { thinking, toolCalls, phase },
  expanded,
  onExpandedChange,
  className,
}: ReasoningPanelProps) {
  const statusLabel = getActivityLabel(phase);
  const showThinkingAnimation = phase === "thinking" && !thinking;

  return (
    <section
      className={cn("w-full max-w-[90%] text-xs leading-relaxed text-muted-foreground", className)}
      aria-label="Assistant reasoning"
    >
      <div className="flex items-start gap-1">
        <button
          type="button"
          className="touch-target mt-0.5 shrink-0 rounded-sm p-0.5 text-muted-foreground/70 transition-colors hover:text-muted-foreground"
          aria-expanded={expanded}
          aria-label={expanded ? "Collapse reasoning" : "Expand reasoning"}
          onClick={() => onExpandedChange(!expanded)}
        >
          <ChevronDown
            className={cn("size-3.5 transition-transform", expanded ? "rotate-180" : "rotate-0")}
            aria-hidden
          />
        </button>

        {expanded ? (
          <div className="min-w-0 flex-1 space-y-2 pb-1">
            {thinking ? (
              <pre className="m-0 max-h-56 overflow-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-muted-foreground">
                {thinking}
              </pre>
            ) : showThinkingAnimation ? (
              <ThinkingIndicator className="m-0 text-xs" />
            ) : (
              <p className="m-0">{statusLabel}</p>
            )}

            {toolCalls.length > 0 ? <ToolActivityList toolCalls={toolCalls} /> : null}
          </div>
        ) : (
          <button
            type="button"
            className="touch-target min-w-0 flex-1 py-0.5 text-left text-muted-foreground transition-colors hover:text-foreground/70"
            aria-expanded={expanded}
            onClick={() => onExpandedChange(true)}
          >
            {showThinkingAnimation ? (
              <ThinkingIndicator className="m-0 text-xs" />
            ) : (
              <span>{statusLabel}</span>
            )}
          </button>
        )}
      </div>
    </section>
  );
}

const STATE_LABELS: Record<ToolCallPart["state"], string | null> = {
  waiting: "waiting for your approval",
  ready: "running",
  running: "running",
  finished: null,
  failed: "failed",
  denied: "declined",
  cancelled: "cancelled",
};

function ToolActivityList({ toolCalls }: { toolCalls: ToolCallPart[] }) {
  return (
    <ul className="m-0 list-none space-y-1 p-0">
      {toolCalls.map((call) => {
        const label = STATE_LABELS[call.state];

        return (
          <li key={call.id} className="flex items-center gap-2">
            <span
              className={cn(
                "size-1 shrink-0 rounded-full",
                isActiveToolCall(call)
                  ? "animate-pulse bg-muted-foreground/80"
                  : "bg-muted-foreground/40",
              )}
              aria-hidden
            />
            <span className="min-w-0 truncate">{formatToolLabel(call.name)}</span>
            {label ? <span className="shrink-0 text-muted-foreground/80">· {label}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
