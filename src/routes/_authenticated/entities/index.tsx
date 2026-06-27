import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRight, Database } from "lucide-react";

import ExploreShell from "#/components/ExploreShell.tsx";
import { ColumnTypeIcon } from "#/lib/entities/column-type-icon.tsx";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { loadEntitiesIndex } from "#/lib/entities/explore.functions.ts";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/entities/")({
  loader: () => loadEntitiesIndex(),
  component: EntitiesIndexPage,
});

function EntitiesIndexPage() {
  const { entities, linkCountByEntity } = Route.useLoaderData();

  return (
    <ExploreShell>
      <div className="space-y-5">
        <div className="space-y-2">
          <h1 className="font-heading text-2xl font-semibold tracking-tight">Entities</h1>
          <p className="m-0 text-sm text-muted-foreground">
            Browse registered tables, their columns, and stored rows.
          </p>
        </div>

        {entities.length === 0 ? (
          <Card>
            <div className="flex flex-col items-center gap-3 px-5 py-8 text-center">
              <Database className="size-8 text-muted-foreground" aria-hidden />
              <p className="m-0 text-sm text-muted-foreground">
                No entities yet. Use chat to create your first entity.
              </p>
              <Link to="/" className={cn(buttonVariants())}>
                Open chat
              </Link>
            </div>
          </Card>
        ) : (
          <ul className="m-0 divide-y divide-border rounded-xl border border-border p-0">
            {entities.map((entity) => {
              const linkCount = linkCountByEntity[entity.name] ?? 0;
              const userColumns = entity.columns.filter((column) => column.name !== "id");

              return (
                <li key={entity.id}>
                  <Link
                    to="/entities/$entity"
                    params={{ entity: entity.name }}
                    className="block px-4 py-4 no-underline transition-colors hover:bg-muted/40"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="m-0 truncate font-heading text-lg font-medium">
                        {entity.name}
                      </h2>
                      <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    </div>

                    {entity.description ? (
                      <p className="m-0 mt-1.5 text-sm text-muted-foreground">
                        {entity.description}
                      </p>
                    ) : null}

                    {userColumns.length > 0 ? (
                      <ul className="m-0 mt-2.5 flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0">
                        {userColumns.map((column) => (
                          <li
                            key={column.name}
                            className="flex items-center gap-1.5 text-sm text-muted-foreground"
                          >
                            <ColumnTypeIcon type={column.type} />
                            <span>{column.name}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="m-0 mt-2 text-sm text-muted-foreground">id only</p>
                    )}

                    <p className="m-0 mt-2 text-xs text-muted-foreground">
                      {userColumns.length} column{userColumns.length === 1 ? "" : "s"}
                      {linkCount > 0 ? ` · ${linkCount} link${linkCount === 1 ? "" : "s"}` : ""}
                      {" · "}Created {formatEntityDate(entity.createdAt)}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </ExploreShell>
  );
}
