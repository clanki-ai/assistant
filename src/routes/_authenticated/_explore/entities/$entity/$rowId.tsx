import { Link, createFileRoute } from "@tanstack/react-router";

import ExplorePagePending from "#/components/ExplorePagePending.tsx";
import { formatCellValue } from "#/lib/entities/display.ts";
import { loadEntityRow } from "#/lib/entities/explore.functions.ts";

export const Route = createFileRoute("/_authenticated/_explore/entities/$entity/$rowId")({
  staticData: {
    exploreTitle: "Row",
  },
  loader: ({ params }) => loadEntityRow({ data: { entity: params.entity, rowId: params.rowId } }),
  staleTime: 15_000,
  pendingComponent: ExplorePagePending,
  component: EntityRowPage,
});

function EntityRowPage() {
  const { entity, row, outgoingLinks } = Route.useLoaderData();
  const linkByColumn = new Map(outgoingLinks.map((link) => [link.columnName, link]));

  return (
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
  );
}
