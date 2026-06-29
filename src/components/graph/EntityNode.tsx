import { Link } from "@tanstack/react-router";
import { Handle, type NodeProps, Position } from "@xyflow/react";

import { type EntityFlowNode, MAX_VISIBLE_COLUMNS } from "#/lib/graph/layout.ts";
import { ColumnTypeIcon } from "#/lib/entities/column-type-icon.tsx";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const hiddenHandleClass = "!h-2 !w-2 !border-border !bg-muted-foreground/40";

export function EntityNode({ data, selected }: NodeProps<EntityFlowNode>) {
  const { entity, connected, direction, width } = data;
  const columns = entity.columns.filter((column) => column.name !== "id");
  const visibleColumns = columns.slice(0, MAX_VISIBLE_COLUMNS);
  const hiddenCount = columns.length - visibleColumns.length;

  const targetPosition = direction === "TB" ? Position.Top : Position.Left;
  const sourcePosition = direction === "TB" ? Position.Bottom : Position.Right;

  return (
    <div
      style={{ width }}
      className={cn(
        "overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-sm transition-colors",
        selected ? "border-primary ring-2 ring-primary/30" : "hover:border-muted-foreground/40",
        !connected && "border-dashed",
      )}
    >
      <Handle type="target" position={targetPosition} className={hiddenHandleClass} />
      <Handle type="source" position={sourcePosition} className={hiddenHandleClass} />

      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2.5">
        <Link
          to="/entities/$entity"
          params={{ entity: entity.name }}
          className="min-w-0 truncate font-heading text-sm font-semibold tracking-tight no-underline hover:underline"
          title={`Open ${entity.name}`}
        >
          {entity.name}
        </Link>
        {entity.managedBy ? (
          <Badge variant="secondary" className="shrink-0 capitalize">
            {entity.managedBy}
          </Badge>
        ) : null}
      </div>

      {columns.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-2.5">
          {visibleColumns.map((column) => (
            <li
              key={column.name}
              className="flex items-center gap-1.5 text-xs text-muted-foreground"
            >
              <ColumnTypeIcon type={column.type} />
              <span className="truncate text-foreground/80">{column.name}</span>
              {column.required ? <span className="text-[10px] uppercase">req</span> : null}
            </li>
          ))}
          {hiddenCount > 0 ? (
            <li className="text-xs text-muted-foreground">+{hiddenCount} more</li>
          ) : null}
        </ul>
      ) : (
        <p className="m-0 px-2.5 py-2 text-xs italic text-muted-foreground">id only</p>
      )}
    </div>
  );
}
