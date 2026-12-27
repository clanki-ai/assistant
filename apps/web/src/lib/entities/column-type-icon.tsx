import { Hash, Link2, Sigma, ToggleLeft, Type } from "lucide-react";

import type { ShownColumn } from "@clanki/client/data/entities";
import type { ColumnType } from "@clanki/contracts/ontology/types";

const kinds = {
  text: { icon: Type, label: "Text" },
  integer: { icon: Hash, label: "Whole number" },
  real: { icon: Sigma, label: "Number" },
  boolean: { icon: ToggleLeft, label: "Yes or no" },
  link: { icon: Link2, label: "Link" },
} as const satisfies Record<ColumnType | "link", { icon: typeof Type; label: string }>;

type ColumnTypeIconProps = {
  column: ShownColumn;
};

export function ColumnTypeIcon({ column }: ColumnTypeIconProps) {
  const { icon: Icon, label } = kinds[column.target === null ? column.type : "link"];

  return (
    <span title={label} className="inline-flex shrink-0">
      <Icon className="size-3.5 text-muted-foreground" aria-label={label} />
    </span>
  );
}
