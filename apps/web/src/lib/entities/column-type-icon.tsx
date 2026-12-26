import { Hash, Sigma, ToggleLeft, Type } from "lucide-react";

import type { ColumnType } from "@clanki/contracts/ontology/types";

const columnTypeConfig = {
  text: { icon: Type, label: "Text" },
  integer: { icon: Hash, label: "Integer" },
  real: { icon: Sigma, label: "Number" },
  boolean: { icon: ToggleLeft, label: "Boolean" },
} as const satisfies Record<ColumnType, { icon: typeof Type; label: string }>;

type ColumnTypeIconProps = {
  type: ColumnType;
};

export function ColumnTypeIcon({ type }: ColumnTypeIconProps) {
  const { icon: Icon, label } = columnTypeConfig[type];

  return (
    <span title={label} className="inline-flex shrink-0">
      <Icon className="size-3.5 text-muted-foreground" aria-label={label} />
    </span>
  );
}
