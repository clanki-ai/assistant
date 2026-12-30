import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import type { ServiceStatus } from "@clanki/client/connections";
import { Badge } from "@/components/ui/badge";
import { ItemGroup } from "@/components/ui/item";

const STATUS_VARIANTS = {
  connected: "success",
  busy: "secondary",
  "needs-attention": "destructive",
} as const;

export function StatusBadge({ status: { type, label } }: { status: ServiceStatus }) {
  return <Badge variant={STATUS_VARIANTS[type]}>{label}</Badge>;
}

export function IconTile({ children }: { children: ReactNode }) {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary font-medium">
      {children}
    </span>
  );
}

/** Separate cards in two columns when there is room for them. */
export function IntegrationGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <h3 className="font-heading font-medium">{title}</h3>
      <ItemGroup
        role="list"
        className="sm:grid sm:grid-cols-2 sm:gap-3 sm:divide-y-0 sm:overflow-visible sm:rounded-none sm:border-0"
      >
        {children}
      </ItemGroup>
    </section>
  );
}

/** Always two lines, so that all items are equally high. */
export function IntegrationItem({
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
    <div role="listitem" className="min-w-0">
      <button
        type="button"
        onClick={onOpen}
        className="flex h-full w-full items-center gap-3 border-border px-4 py-3 text-left text-sm transition-colors outline-none sm:rounded-2xl sm:border sm:p-3 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset"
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
    </div>
  );
}
