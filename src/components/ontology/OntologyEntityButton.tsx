import { Database } from "lucide-react";

import { cn } from "@/lib/utils";

type OntologyEntityButtonProps = {
  name: string;
  className?: string;
  size?: "xs" | "sm";
};

export function OntologyEntityButton({ name, className, size = "xs" }: OntologyEntityButtonProps) {
  return (
    <span
      aria-label={`Entity ${name}`}
      className={cn(
        "inline-flex max-w-full shrink-0 items-center gap-1 rounded-2xl border border-border bg-muted/50 align-middle font-mono font-medium text-foreground",
        size === "xs" ? "h-5 px-2 text-xs" : "h-6 px-2.5 text-xs",
        className,
      )}
    >
      <Database
        className={cn("shrink-0 text-muted-foreground", size === "xs" ? "size-3" : "size-3.5")}
        aria-hidden
      />
      <span className="truncate">{name}</span>
    </span>
  );
}
