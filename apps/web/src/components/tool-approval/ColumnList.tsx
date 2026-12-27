import { ColumnTypeIcon } from "#/lib/entities/column-type-icon.tsx";
import type { EntityColumn } from "@clanki/contracts/ontology/types";

type ColumnListProps = {
  title: string;
  columns: readonly EntityColumn[];
};

export function ColumnList({ title, columns }: ColumnListProps) {
  return (
    <>
      <p className="m-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {title}
      </p>
      <ul className="m-0 list-none space-y-1.5 p-0">
        {columns.map((column) => (
          <li
            key={column.name}
            className="flex items-center justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2"
          >
            <span className="flex min-w-0 items-center gap-2">
              <ColumnTypeIcon type={column.type} />
              <span className="truncate font-medium text-foreground">{column.name}</span>
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {column.type}
              <span aria-hidden> · </span>
              {column.required ? "required" : "optional"}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
