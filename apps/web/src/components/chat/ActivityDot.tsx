import { cn } from "@/lib/utils";

/** Stands still when the user has to do something. Without a label, when a text next to it says so. */
export function ActivityDot({ isWorking, label }: { isWorking: boolean; label?: string }) {
  return (
    <span
      {...(label === undefined
        ? { "aria-hidden": true }
        : { role: "img", "aria-label": label, title: label })}
      className={cn(
        "size-2 shrink-0 rounded-full",
        isWorking ? "animate-pulse bg-muted-foreground" : "bg-attention",
      )}
    />
  );
}
