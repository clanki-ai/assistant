import { Database } from "lucide-react";
import type { ReactNode } from "react";

/** The name of a table or row, wherever a text mentions the user's data. */
export function DataChip({ children }: { children: ReactNode }) {
  return (
    <span className="mx-0.5 inline-block max-w-full rounded-md border border-border bg-background px-1.5 text-[0.9em] leading-[1.35] font-medium text-foreground">
      <Database
        className="mr-1 inline size-[0.95em] align-[-0.12em] text-primary dark:text-amber-500"
        aria-hidden
      />
      {children}
    </span>
  );
}
