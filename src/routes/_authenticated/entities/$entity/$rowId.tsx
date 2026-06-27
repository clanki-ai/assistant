import { Link, createFileRoute } from "@tanstack/react-router";

import ExploreShell from "#/components/ExploreShell.tsx";
import { ColumnTypeIcon } from "#/lib/entities/column-type-icon.tsx";
import { formatCellValue } from "#/lib/entities/display.ts";
import { loadEntityRow } from "#/lib/entities/explore.functions.ts";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

export const Route = createFileRoute("/_authenticated/entities/$entity/$rowId")({
  loader: ({ params }) => loadEntityRow({ data: { entity: params.entity, rowId: params.rowId } }),
  component: EntityRowPage,
});

function EntityRowPage() {
  const { entity, row, outgoingLinks } = Route.useLoaderData();
  const linkByColumn = new Map(outgoingLinks.map((link) => [link.columnName, link]));

  return (
    <ExploreShell
      backTo={{
        to: "/entities/$entity",
        params: { entity: entity.name },
        label: `Back to ${entity.name}`,
      }}
    >
      <div className="space-y-5">
        <div className="space-y-1">
          <p className="m-0 text-xs uppercase tracking-[0.14em] text-muted-foreground">Row</p>
          <h1 className="font-heading text-[clamp(1.35rem,4.5vw,2rem)] font-semibold tracking-tight">
            {entity.name} #{row.id}
          </h1>
        </div>

        <Card>
          <CardContent className="p-0">
            {entity.columns.map((column, index) => {
              const value = row[column.name];
              const link = linkByColumn.get(column.name);

              return (
                <div key={column.name}>
                  {index > 0 ? <Separator /> : null}
                  <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <div className="flex items-center gap-1.5">
                        <ColumnTypeIcon type={column.type} />
                        <p className="m-0 text-sm font-medium">{column.name}</p>
                      </div>
                      {column.description ? (
                        <p className="m-0 pl-[1.625rem] text-xs text-muted-foreground">
                          {column.description}
                        </p>
                      ) : null}
                    </div>

                    <div className="min-w-0 text-sm sm:max-w-[60%] sm:text-right">
                      {link?.target && value != null ? (
                        <Link
                          to="/entities/$entity/$rowId"
                          params={{ entity: link.target, rowId: String(value) }}
                          className="break-all font-medium"
                        >
                          {formatCellValue(value)}
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            → {link.target}
                          </span>
                        </Link>
                      ) : column.name === "body_text" || column.name === "body_html" ? (
                        <pre className="m-0 max-h-96 overflow-auto whitespace-pre-wrap break-words text-left font-sans">
                          {formatCellValue(value)}
                        </pre>
                      ) : (
                        <span className="break-all">{formatCellValue(value)}</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </ExploreShell>
  );
}
