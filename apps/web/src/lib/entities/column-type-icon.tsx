import { Hash, Sigma, ToggleLeft, Type } from "lucide-react";

import type { ColumnType } from "@clanki/contracts/ontology/types";
import { cn } from "@/lib/utils";

const columnTypeConfig = {
  text: { icon: Type, label: "Text" },
  integer: { icon: Hash, label: "Integer" },
  real: { icon: Sigma, label: "Number" },
  boolean: { icon: ToggleLeft, label: "Boolean" },
} as const satisfies Record<ColumnType, { icon: typeof Type; label: string }>;

type ColumnTypeIconProps = {
  type: ColumnType;
  className?: string;
};

export function ColumnTypeIcon({ type, className }: ColumnTypeIconProps) {
  const { icon: Icon, label } = columnTypeConfig[type];

  return (
    <span title={label} className="inline-flex shrink-0">
      <Icon className={cn("size-3.5 text-muted-foreground", className)} aria-label={label} />
    </span>
  );
}
