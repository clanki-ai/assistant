import { Link, createFileRoute, notFound } from "@tanstack/react-router";

import ExploreShell from "#/components/ExploreShell.tsx";
import { formatCellValue } from "#/lib/entities/display.ts";
import { getEntityWithColumns } from "#/lib/ontology/entities.ts";
import { listLinks } from "#/lib/ontology/links.ts";
import { listRows } from "#/lib/ontology/rows.ts";

export const Route = createFileRoute("/entities/$entity/$rowId")({
  loader: async ({ params }) => {
    const rowId = Number.parseInt(params.rowId, 10);
    if (!Number.isFinite(rowId) || rowId <= 0) {
      throw notFound();
    }

    const entity = await getEntityWithColumns(params.entity);
    if (!entity) {
      throw notFound();
    }

    const [rows, links] = await Promise.all([
      listRows(params.entity, { filters: { id: rowId }, limit: 1 }),
      listLinks(),
    ]);

    const row = rows[0];
    if (!row) {
      throw notFound();
    }

    const outgoingLinks = links.filter((link) => link.source === params.entity);

    return { entity, row, outgoingLinks };
  },
  component: EntityRowPage,
});

function EntityRowPage() {
  const { entity, row, outgoingLinks } = Route.useLoaderData();
  const linkByColumn = new Map(outgoingLinks.map((link) => [link.columnName, link]));

  return (
    <ExploreShell
      title={`${entity.name} #${row.id}`}
      backTo={{
        to: "/entities/$entity",
        params: { entity: entity.name },
        label: `Back to ${entity.name}`,
      }}
    >
      <div className="rise-in space-y-5">
        <div className="space-y-1">
          <p className="demo-muted m-0 text-xs uppercase tracking-[0.14em]">Row</p>
          <h1 className="demo-title display-title text-[clamp(1.35rem,4.5vw,2rem)]">
            {entity.name} #{row.id}
          </h1>
        </div>

        <section className="demo-panel space-y-0 divide-y divide-[var(--line)] p-0">
          {entity.columns.map((column) => {
            const value = row[column.name];
            const link = linkByColumn.get(column.name);

            return (
              <div
                key={column.name}
                className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
              >
                <div className="min-w-0">
                  <p className="m-0 text-sm font-semibold text-[var(--sea-ink)]">{column.name}</p>
                  <p className="demo-muted m-0 text-xs">{column.type}</p>
                </div>

                <div className="min-w-0 text-sm text-[var(--sea-ink)] sm:max-w-[60%] sm:text-right">
                  {link?.target && value != null ? (
                    <Link
                      to="/entities/$entity/$rowId"
                      params={{ entity: link.target, rowId: String(value) }}
                      className="break-all font-medium"
                    >
                      {formatCellValue(value)}
                      <span className="demo-muted font-normal"> → {link.target}</span>
                    </Link>
                  ) : (
                    <span className="break-all">{formatCellValue(value)}</span>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      </div>
    </ExploreShell>
  );
}
