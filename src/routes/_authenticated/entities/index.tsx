import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRight, Database } from "lucide-react";

import ExploreShell from "#/components/ExploreShell.tsx";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { loadEntitiesIndex } from "#/lib/entities/explore.functions.ts";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/entities/")({
  loader: () => loadEntitiesIndex(),
  component: EntitiesIndexPage,
});

function EntitiesIndexPage() {
  const { entities, linkCountByEntity } = Route.useLoaderData();

  return (
    <ExploreShell title="Entities">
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
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {entities.map((entity) => {
              const linkCount = linkCountByEntity[entity.name] ?? 0;
              const userColumns = entity.columns.filter((column) => column.name !== "id");

              return (
                <li key={entity.id}>
                  <Link
                    to="/entities/$entity"
                    params={{ entity: entity.name }}
                    className="block no-underline"
                  >
                    <Card size="sm" className="transition-colors hover:bg-muted/30">
                      <CardHeader className="pb-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <CardTitle className="truncate">{entity.name}</CardTitle>
                              <Badge variant="secondary">
                                {userColumns.length} col{userColumns.length === 1 ? "" : "s"}
                              </Badge>
                              {linkCount > 0 ? (
                                <Badge variant="outline">
                                  {linkCount} link{linkCount === 1 ? "" : "s"}
                                </Badge>
                              ) : null}
                            </div>

                            <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
                              {userColumns.length === 0 ? (
                                <span className="text-xs text-muted-foreground">id only</span>
                              ) : (
                                userColumns.map((column) => (
                                  <Badge key={column.name} variant="outline" className="shrink-0">
                                    {column.name}
                                    <span className="font-normal opacity-70">{column.type}</span>
                                  </Badge>
                                ))
                              )}
                            </div>

                            <CardDescription>
                              Created {formatEntityDate(entity.createdAt)}
                            </CardDescription>
                          </div>

                          <ArrowRight
                            className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                            aria-hidden
                          />
                        </div>
                      </CardHeader>
                    </Card>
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
