import { ColumnTypeIcon } from "#/lib/entities/column-type-icon.tsx";
import type { EntityColumn } from "#/lib/ontology/types.ts";

type ColumnListProps = {
  columns: Array<EntityColumn>;
};

export default function ColumnList({ columns }: ColumnListProps) {
  return (
    <ul className="m-0 list-none space-y-1.5 p-0">
      {columns.map((column) => (
        <li key={column.name} className="rounded-lg bg-muted/60 px-3 py-2">
          <span className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2">
              <ColumnTypeIcon type={column.type} />
              <span className="truncate font-medium text-foreground">{column.name}</span>
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {column.type}
              <span aria-hidden> · </span>
              {column.required ? "required" : "optional"}
            </span>
          </span>
          {column.description ? (
            <span className="mt-1 block text-xs text-muted-foreground">{column.description}</span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
