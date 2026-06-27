import { ChevronDown } from "lucide-react";

import ThinkingIndicator from "#/components/ThinkingIndicator.tsx";
import {
  formatToolLabel,
  getReasoningStatusLabel,
  type AssistantActivityPhase,
  type AssistantActivitySnapshot,
} from "#/lib/ai/chat-reasoning.ts";
import { Marker, MarkerContent } from "@/components/ui/marker";
import { cn } from "@/lib/utils";

type ReasoningPanelProps = {
  snapshot: AssistantActivitySnapshot;
  phase: AssistantActivityPhase;
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  className?: string;
};

export default function ReasoningPanel({
  snapshot,
  phase,
  expanded,
  onExpandedChange,
  className,
}: ReasoningPanelProps) {
  const statusLabel = getReasoningStatusLabel(phase);
  const showThinkingAnimation = phase === "thinking" && !snapshot.hasThinking;

  return (
    <Marker
      role={showThinkingAnimation ? "status" : undefined}
      className={cn("w-full max-w-[90%] text-xs leading-relaxed text-muted-foreground", className)}
      aria-label="Assistant reasoning"
    >
      <div className="flex w-full items-start gap-1">
        <button
          type="button"
          className="mt-0.5 shrink-0 rounded-sm p-0.5 text-muted-foreground/70 transition-colors hover:text-muted-foreground"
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
            {snapshot.hasThinking ? (
              <pre className="m-0 max-h-56 overflow-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-muted-foreground">
                {snapshot.thinkingContent}
              </pre>
            ) : showThinkingAnimation ? (
              <MarkerContent>
                <ThinkingIndicator className="m-0 text-xs" />
              </MarkerContent>
            ) : (
              <MarkerContent>{statusLabel}</MarkerContent>
            )}

            {snapshot.hasToolActivity ? <ToolActivityList snapshot={snapshot} /> : null}
          </div>
        ) : (
          <button
            type="button"
            className="min-w-0 flex-1 py-0.5 text-left text-muted-foreground transition-colors hover:text-foreground/70"
            aria-expanded={expanded}
            onClick={() => onExpandedChange(true)}
          >
            {showThinkingAnimation ? (
              <MarkerContent>
                <ThinkingIndicator className="m-0 text-xs" />
              </MarkerContent>
            ) : (
              <MarkerContent>{statusLabel}</MarkerContent>
            )}
          </button>
        )}
      </div>
    </Marker>
  );
}

type ToolActivityListProps = {
  snapshot: AssistantActivitySnapshot;
};

function ToolActivityList({ snapshot }: ToolActivityListProps) {
  if (!snapshot.hasToolActivity) {
    return null;
  }

  return (
    <ul className="m-0 list-none space-y-1 p-0">
      {snapshot.toolCalls.map((toolCall) => {
        const isActive = toolCall.state !== "complete";

        return (
          <li key={toolCall.id} className="flex items-center gap-2">
            <span
              className={cn(
                "size-1 shrink-0 rounded-full",
                isActive ? "animate-pulse bg-muted-foreground/80" : "bg-muted-foreground/40",
              )}
              aria-hidden
            />
            <span className="min-w-0 truncate">{formatToolLabel(toolCall.name)}</span>
            {isActive ? <span className="shrink-0 text-muted-foreground/80">· running</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
