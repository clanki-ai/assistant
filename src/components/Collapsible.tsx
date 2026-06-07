import { useState } from "react";
import { ChevronRight } from "lucide-react";

type CollapsibleProps = {
  label: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  forceOpen?: boolean;
};

export default function Collapsible({
  label,
  children,
  defaultOpen = false,
  forceOpen = false,
}: CollapsibleProps) {
  const [open, setOpen] = useState(defaultOpen || forceOpen);

  const isOpen = forceOpen || open;

  return (
    <div className="rounded-lg border border-[var(--line)] bg-[var(--surface)]">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-xs font-medium text-[var(--sea-ink-soft)]"
        aria-expanded={isOpen}
      >
        <ChevronRight
          className={`size-3.5 shrink-0 transition-transform ${isOpen ? "rotate-90" : ""}`}
          aria-hidden
        />
        <span className="truncate">{label}</span>
      </button>
      {isOpen ? <div className="border-t border-[var(--line)] px-3 py-2">{children}</div> : null}
    </div>
  );
}
