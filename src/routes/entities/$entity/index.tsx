import { Link, createFileRoute, notFound } from "@tanstack/react-router";

import ExploreShell from "#/components/ExploreShell.tsx";
import {
  formatCellValue,
  formatEntityDate,
  getRowPrimaryLabel,
} from "#/lib/entities/display.ts";
import { getEntityWithColumns } from "#/lib/ontology/entities.ts";
import { listLinks } from "#/lib/ontology/links.ts";
import { listRows } from "#/lib/ontology/rows.ts";

export const Route = createFileRoute("/entities/$entity/")({
  loader: async ({ params }) => {
    const entity = await getEntityWithColumns(params.entity);
    if (!entity) {
      throw notFound();
    }

    const [rows, links] = await Promise.all([
      listRows(params.entity, { sort: "id", order: "desc", limit: 100 }),
      listLinks(),
    ]);

    const entityLinks = links.filter(
      (link) => link.source === params.entity || link.target === params.entity,
    );

    return { entity, rows, entityLinks };
  },
  component: EntityDetailPage,
});

function EntityDetailPage() {
  const { entity, rows, entityLinks } = Route.useLoaderData();
  const userColumns = entity.columns.filter((column) => column.name !== "id");
  const displayColumns = entity.columns.filter((column) => !column.name.endsWith("_id"));

  return (
    <ExploreShell
      title={entity.name}
      backTo={{ to: "/entities", label: "Back to entities" }}
    >
      <div className="rise-in space-y-6">
        <div className="space-y-2">
          <p className="demo-muted m-0 text-xs uppercase tracking-[0.14em]">Entity</p>
          <h1 className="demo-title display-title text-[clamp(1.5rem,5vw,2.25rem)]">
            {entity.name}
          </h1>
          <p className="demo-muted m-0 text-sm">
            Created {formatEntityDate(entity.createdAt)} · {rows.length} row
            {rows.length === 1 ? "" : "s"}
          </p>
        </div>

        <section className="space-y-3">
          <h2 className="demo-section-title">Schema</h2>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <span className="demo-pill shrink-0">
              id <span className="font-normal opacity-70">integer</span>
            </span>
            {userColumns.map((column) => (
              <span key={column.name} className="demo-pill shrink-0">
                {column.name}
                <span className="font-normal opacity-70">{column.type}</span>
                {column.required ? <span className="font-normal opacity-70">required</span> : null}
              </span>
            ))}
          </div>
        </section>

        {entityLinks.length > 0 ? (
          <section className="space-y-3">
            <h2 className="demo-section-title">Links</h2>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {entityLinks.map((link) => (
                <li key={link.id} className="demo-list-item text-sm text-[var(--sea-ink)]">
                  {link.source === entity.name ? (
                    <>
                      <span className="font-medium">{link.linkName}</span>
                      <span className="demo-muted"> → </span>
                      {link.target ? (
                        <Link
                          to="/entities/$entity"
                          params={{ entity: link.target }}
                          className="font-medium"
                        >
                          {link.target}
                        </Link>
                      ) : (
                        <span>unknown</span>
                      )}
                      <span className="demo-muted"> via {link.columnName}</span>
                    </>
                  ) : (
                    <>
                      Referenced by{" "}
                      {link.source ? (
                        <Link
                          to="/entities/$entity"
                          params={{ entity: link.source }}
                          className="font-medium"
                        >
                          {link.source}
                        </Link>
                      ) : (
                        <span>unknown</span>
                      )}
                      <span className="demo-muted"> ({link.linkName})</span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <h2 className="demo-section-title">Rows</h2>
            <span className="demo-muted text-xs">
              Showing up to {rows.length}
            </span>
          </div>

          {rows.length === 0 ? (
            <div className="demo-panel">
              <p className="demo-muted m-0 text-sm">No rows yet for this entity.</p>
            </div>
          ) : (
            <>
              <ul className="m-0 flex list-none flex-col gap-2 p-0 md:hidden">
                {rows.map((row) => (
                  <li key={row.id}>
                    <Link
                      to="/entities/$entity/$rowId"
                      params={{ entity: entity.name, rowId: String(row.id) }}
                      className="demo-list-item block no-underline transition-colors hover:border-[color-mix(in_oklab,var(--lagoon-deep)_35%,var(--line))] hover:bg-[var(--link-bg-hover)]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="m-0 truncate font-semibold text-[var(--sea-ink)]">
                            {getRowPrimaryLabel(row, entity.columns)}
                          </p>
                          <p className="demo-muted m-0 mt-1 text-xs">id {row.id}</p>
                        </div>
                      </div>

                      {displayColumns.length > 0 ? (
                        <dl className="mt-3 grid grid-cols-1 gap-2">
                          {displayColumns.slice(0, 3).map((column) => (
                            <div
                              key={column.name}
                              className="flex items-baseline justify-between gap-3 text-xs"
                            >
                              <dt className="demo-muted shrink-0">{column.name}</dt>
                              <dd className="m-0 truncate text-right text-[var(--sea-ink)]">
                                {formatCellValue(row[column.name])}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>

              <div className="demo-table-shell hidden md:block">
                <table className="demo-table">
                  <thead>
                    <tr>
                      {entity.columns.map((column) => (
                        <th key={column.name}>{column.name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        {entity.columns.map((column) => (
                          <td key={column.name}>
                            {column.name === "id" ? (
                              <Link
                                to="/entities/$entity/$rowId"
                                params={{ entity: entity.name, rowId: String(row.id) }}
                                className="font-medium"
                              >
                                {formatCellValue(row[column.name])}
                              </Link>
                            ) : (
                              formatCellValue(row[column.name])
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </ExploreShell>
  );
}
