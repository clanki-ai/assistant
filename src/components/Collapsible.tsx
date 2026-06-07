import { useState } from "react";
import { ChevronRight } from "lucide-react";

type CollapsibleProps = {
  label: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  forceOpen?: boolean;
  variant?: "default" | "subtle";
  className?: string;
};

export default function Collapsible({
  label,
  children,
  defaultOpen = false,
  forceOpen = false,
  variant = "default",
  className = "",
}: CollapsibleProps) {
  const [open, setOpen] = useState(defaultOpen || forceOpen);

  const isOpen = forceOpen || open;
  const isSubtle = variant === "subtle";

  return (
    <div
      className={
        isSubtle
          ? `max-w-full ${className}`
          : `rounded-lg border border-[var(--line)] bg-[var(--surface)] ${className}`
      }
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className={
          isSubtle
            ? "inline-flex max-w-full items-center gap-1 py-0.5 text-left text-[11px] text-[var(--sea-ink-soft)] opacity-55 transition-opacity hover:opacity-90"
            : "flex w-full items-center gap-1.5 px-3 py-2 text-left text-xs font-medium text-[var(--sea-ink-soft)]"
        }
        aria-expanded={isOpen}
      >
        <ChevronRight
          className={`shrink-0 transition-transform ${isSubtle ? "size-3" : "size-3.5"} ${isOpen ? "rotate-90" : ""}`}
          aria-hidden
        />
        <span className="truncate">{label}</span>
      </button>
      {isOpen ? (
        <div
          className={
            isSubtle
              ? "mt-1 max-h-48 overflow-y-auto border-l border-[var(--line)] py-1 pl-2.5"
              : "border-t border-[var(--line)] px-3 py-2"
          }
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
