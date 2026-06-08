import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRight, Database } from "lucide-react";

import ExploreShell from "#/components/ExploreShell.tsx";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { listEntities } from "#/lib/ontology/entities.ts";
import { listLinks } from "#/lib/ontology/links.ts";

export const Route = createFileRoute("/entities/")({
  loader: async () => {
    const [entities, links] = await Promise.all([listEntities(), listLinks()]);

    const linkCountByEntity = new Map<string, number>();
    for (const link of links) {
      if (link.source) {
        linkCountByEntity.set(link.source, (linkCountByEntity.get(link.source) ?? 0) + 1);
      }
      if (link.target) {
        linkCountByEntity.set(link.target, (linkCountByEntity.get(link.target) ?? 0) + 1);
      }
    }

    return { entities, linkCountByEntity };
  },
  component: EntitiesIndexPage,
});

function EntitiesIndexPage() {
  const { entities, linkCountByEntity } = Route.useLoaderData();

  return (
    <ExploreShell title="Entities">
      <div className="rise-in space-y-5">
        <div className="space-y-2">
          <h1 className="demo-title display-title">Entities</h1>
          <p className="demo-muted m-0 text-sm leading-relaxed">
            Browse registered tables, their columns, and stored rows.
          </p>
        </div>

        {entities.length === 0 ? (
          <div className="demo-panel space-y-3 text-center">
            <Database className="mx-auto size-8 text-[var(--sea-ink-soft)]" aria-hidden />
            <p className="demo-muted m-0 text-sm">
              No entities yet. Use chat to create your first entity.
            </p>
            <Link to="/" className="demo-button inline-flex no-underline">
              Open chat
            </Link>
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {entities.map((entity) => {
              const linkCount = linkCountByEntity.get(entity.name) ?? 0;
              const userColumns = entity.columns.filter((column) => column.name !== "id");

              return (
                <li key={entity.id}>
                  <Link
                    to="/entities/$entity"
                    params={{ entity: entity.name }}
                    className="demo-list-item group flex items-start justify-between gap-3 no-underline transition-colors hover:border-[color-mix(in_oklab,var(--lagoon-deep)_35%,var(--line))] hover:bg-[var(--link-bg-hover)]"
                  >
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold text-[var(--sea-ink)]">
                          {entity.name}
                        </span>
                        <span className="demo-pill">
                          {userColumns.length} col{userColumns.length === 1 ? "" : "s"}
                        </span>
                        {linkCount > 0 ? (
                          <span className="demo-pill">
                            {linkCount} link{linkCount === 1 ? "" : "s"}
                          </span>
                        ) : null}
                      </div>

                      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
                        {userColumns.length === 0 ? (
                          <span className="demo-muted text-xs">id only</span>
                        ) : (
                          userColumns.map((column) => (
                            <span key={column.name} className="demo-pill shrink-0">
                              {column.name}
                              <span className="font-normal opacity-70">{column.type}</span>
                            </span>
                          ))
                        )}
                      </div>

                      <p className="demo-muted m-0 text-xs">
                        Created {formatEntityDate(entity.createdAt)}
                      </p>
                    </div>

                    <ArrowRight
                      className="mt-0.5 size-4 shrink-0 text-[var(--sea-ink-soft)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--sea-ink)]"
                      aria-hidden
                    />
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
