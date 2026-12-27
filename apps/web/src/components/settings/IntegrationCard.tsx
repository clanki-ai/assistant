import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

export function IconTile({ children }: { children: ReactNode }) {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted font-medium">
      {children}
    </span>
  );
}

export function LetterTile({ name }: { name: string }) {
  return <IconTile>{String.fromCodePoint(name.codePointAt(0) ?? 63).toUpperCase()}</IconTile>;
}

export function CardGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <h3 className="font-heading font-medium">{title}</h3>
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">{children}</ul>
    </section>
  );
}

/** Always two lines, so that all cards are equally high. */
export function IntegrationCard({
  icon,
  name,
  badge,
  status,
  description,
  onOpen,
}: {
  icon: ReactNode;
  name: string;
  badge?: ReactNode;
  /** A badge for what needs attention. Below the name, which it would leave no room for. */
  status?: ReactNode;
  description: string;
  onOpen: () => void;
}) {
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onOpen}
        className="flex h-full w-full items-center gap-3 rounded-2xl border border-border p-3 text-left text-sm transition-colors outline-none hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
      >
        {icon}
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="flex items-center gap-2">
            <span className="truncate font-medium" title={name}>
              {name}
            </span>
            {badge}
          </span>
          <span className="flex items-center gap-2 text-muted-foreground">
            {status}
            <span className="truncate">{description}</span>
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    </li>
  );
}
