import { ChevronDown, LoaderCircle } from "lucide-react";

import ThinkingIndicator from "#/components/ThinkingIndicator.tsx";
import {
  formatToolLabel,
  getReasoningStatusLabel,
  type AssistantActivityPhase,
  type AssistantActivitySnapshot,
} from "#/lib/ai/chat-reasoning.ts";
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker";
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
  const hasLiveStatus = showThinkingAnimation || phase === "planning";

  return (
    <section
      className={cn("w-full max-w-[90%] text-xs leading-relaxed text-muted-foreground", className)}
      aria-label="Assistant reasoning"
    >
      <div className="flex items-start gap-1">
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
              <ThinkingStatusMarker />
            ) : (
              <StatusMarker label={statusLabel} live={hasLiveStatus} />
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
              <ThinkingStatusMarker />
            ) : snapshot.hasToolActivity && !snapshot.hasThinking ? (
              <ToolActivitySummary snapshot={snapshot} phase={phase} />
            ) : (
              <StatusMarker label={statusLabel} live={hasLiveStatus} />
            )}
          </button>
        )}
      </div>
    </section>
  );
}

function ThinkingStatusMarker() {
  return (
    <Marker role="status">
      <MarkerContent>
        <ThinkingIndicator className="m-0 text-xs" />
      </MarkerContent>
    </Marker>
  );
}

function StatusMarker({ label, live }: { label: string; live: boolean }) {
  return (
    <Marker role={live ? "status" : undefined}>
      <MarkerContent>{label}</MarkerContent>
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
    <div className="space-y-1">
      {snapshot.toolCalls.map((toolCall) => (
        <ToolCallMarker key={toolCall.id} toolCall={toolCall} />
      ))}
    </div>
  );
}

type ToolCallMarkerProps = {
  toolCall: AssistantActivitySnapshot["toolCalls"][number];
};

function ToolCallMarker({ toolCall }: ToolCallMarkerProps) {
  const isActive = toolCall.state !== "complete";

  return (
    <Marker role={isActive ? "status" : undefined}>
      <MarkerIcon>
        {isActive ? (
          <LoaderCircle className="size-3.5 animate-spin text-muted-foreground" aria-hidden />
        ) : (
          <span className="size-1.5 rounded-full bg-muted-foreground/40" aria-hidden />
        )}
      </MarkerIcon>
      <MarkerContent>
        <span className="min-w-0 truncate">{formatToolLabel(toolCall.name)}</span>
        {isActive ? <span className="text-muted-foreground/80"> · running</span> : null}
      </MarkerContent>
    </Marker>
  );
}

type ToolActivitySummaryProps = {
  snapshot: AssistantActivitySnapshot;
  phase: AssistantActivityPhase;
};

function ToolActivitySummary({ snapshot, phase }: ToolActivitySummaryProps) {
  const toolCall = snapshot.activeToolCalls[0] ?? snapshot.toolCalls[0];
  const label = `${getReasoningStatusLabel(phase)} · ${formatToolLabel(toolCall.name)}`;

  return (
    <Marker role={phase === "planning" ? "status" : undefined}>
      {phase === "planning" ? (
        <MarkerIcon>
          <LoaderCircle className="size-3.5 animate-spin text-muted-foreground" aria-hidden />
        </MarkerIcon>
      ) : null}
      <MarkerContent>{label}</MarkerContent>
    </Marker>
  );
}
