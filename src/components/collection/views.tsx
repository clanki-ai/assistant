import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ArrowRight, Database, Mail, RefreshCw, Trash2, Workflow } from "lucide-react";

import { AutomationStepCard } from "#/components/automations/AutomationStepCard.tsx";
import { TriggerSummary } from "#/components/automations/TriggerSummary.tsx";
import ExploreShell from "#/components/ExploreShell.tsx";
import { OntologyEntityButton } from "#/components/ontology/OntologyEntityButton.tsx";
import { formatRunStatusLabel } from "#/lib/automations/display.ts";
import type {
  AutomationDefinition,
  AutomationRunStatus,
  OntologyEvent,
} from "#/lib/automations/types.ts";
import { ColumnTypeIcon } from "#/lib/entities/column-type-icon.tsx";
import {
  formatCellValue,
  formatEntityDate,
  getEntityListColumns,
  getRowPrimaryLabel,
} from "#/lib/entities/display.ts";
import type { IntegrationRecord } from "#/lib/integrations/types.ts";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

import type { EntityRecord, LinkRecord, RowRecord } from "./fixtures.ts";

type BackTo = NonNullable<Parameters<typeof ExploreShell>[0]["backTo"]>;

export function EntitiesIndexHeader() {
  return (
    <div className="space-y-2">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">Entities</h1>
      <p className="m-0 text-sm text-muted-foreground">
        Browse registered tables, their columns, and stored rows.
      </p>
    </div>
  );
}

export function EntitiesIndexView({
  entities,
  links,
}: {
  entities: EntityRecord[];
  links: LinkRecord[];
}) {
  const linkCountByEntity: Record<string, number> = {};
  for (const link of links) {
    if (link.source) {
      linkCountByEntity[link.source] = (linkCountByEntity[link.source] ?? 0) + 1;
    }
    if (link.target) {
      linkCountByEntity[link.target] = (linkCountByEntity[link.target] ?? 0) + 1;
    }
  }

  return (
    <ExploreShell>
      <div className="space-y-5">
        <EntitiesIndexHeader />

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

export function EntityDetailView({
  entity,
  rows,
  links,
  backTo,
  rowsSection,
}: {
  entity: EntityRecord;
  rows: RowRecord[];
  links: LinkRecord[];
  backTo: BackTo;
  rowsSection?: React.ReactNode;
}) {
  const entityLinks = links.filter(
    (link) => link.source === entity.name || link.target === entity.name,
  );
  const userColumns = entity.columns.filter((column) => column.name !== "id");
  const displayColumns = getEntityListColumns(entity.columns).filter(
    (column) => !column.name.endsWith("_id"),
  );
  const tableColumns = getEntityListColumns(entity.columns);

  return (
    <ExploreShell backTo={backTo}>
      <div className="space-y-6">
        <div className="space-y-2">
          <p className="m-0 text-xs uppercase tracking-[0.14em] text-muted-foreground">Entity</p>
          <h1 className="font-heading text-[clamp(1.5rem,5vw,2.25rem)] font-semibold tracking-tight">
            {entity.name}
          </h1>
          <p className="m-0 text-sm text-muted-foreground">
            Created {formatEntityDate(entity.createdAt)} · {rows.length} row
            {rows.length === 1 ? "" : "s"}
          </p>
        </div>

        <section className="space-y-3">
          <h2 className="text-base font-medium">Schema</h2>
          <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-2 p-0">
            <li className="flex items-center gap-1.5 text-sm">
              <ColumnTypeIcon type="integer" />
              <span>id</span>
            </li>
            {userColumns.map((column) => (
              <li key={column.name} className="flex items-center gap-1.5 text-sm">
                <ColumnTypeIcon type={column.type} />
                <span>
                  {column.name}
                  {column.required ? (
                    <span className="text-muted-foreground"> (required)</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {entityLinks.length > 0 ? (
          <section className="space-y-3">
            <h2 className="text-base font-medium">Links</h2>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {entityLinks.map((link) => (
                <li key={link.id}>
                  <Card size="sm">
                    <CardContent className="py-3 text-sm">
                      {link.source === entity.name ? (
                        <>
                          <span className="font-medium">{link.linkName}</span>
                          <span className="text-muted-foreground"> → </span>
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
                          <span className="text-muted-foreground"> via {link.columnName}</span>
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
                          <span className="text-muted-foreground"> ({link.linkName})</span>
                        </>
                      )}
                    </CardContent>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {rowsSection ?? (
          <EntityRowsSection
            entity={entity}
            rows={rows}
            displayColumns={displayColumns}
            tableColumns={tableColumns}
          />
        )}
      </div>
    </ExploreShell>
  );
}

export function EntityRowsSection({
  entity,
  rows,
  displayColumns,
  tableColumns,
}: {
  entity: EntityRecord;
  rows: RowRecord[];
  displayColumns: EntityRecord["columns"];
  tableColumns: EntityRecord["columns"];
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <h2 className="text-base font-medium">Rows</h2>
        <span className="text-xs text-muted-foreground">Showing up to {rows.length}</span>
      </div>

      {rows.length === 0 ? (
        <Card>
          <CardContent className="py-6">
            <p className="m-0 text-sm text-muted-foreground">No rows yet for this entity.</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <ul className="m-0 flex list-none flex-col gap-2 p-0 md:hidden">
            {rows.map((row) => (
              <li key={row.id}>
                <Link
                  to="/entities/$entity/$rowId"
                  params={{ entity: entity.name, rowId: String(row.id) }}
                  className="block no-underline"
                >
                  <Card size="sm" className="transition-colors hover:bg-muted/30">
                    <CardHeader className="pb-2">
                      <CardTitle className="truncate text-base">
                        {getRowPrimaryLabel(row, entity.columns)}
                      </CardTitle>
                      <CardDescription>id {row.id}</CardDescription>
                    </CardHeader>
                    {displayColumns.length > 0 ? (
                      <CardContent className="pt-0">
                        <dl className="grid grid-cols-1 gap-2">
                          {displayColumns.slice(0, 3).map((column) => (
                            <div
                              key={column.name}
                              className="flex items-baseline justify-between gap-3 text-xs"
                            >
                              <dt className="shrink-0 text-muted-foreground">{column.name}</dt>
                              <dd className="m-0 truncate text-right">
                                {formatCellValue(row[column.name])}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </CardContent>
                    ) : null}
                  </Card>
                </Link>
              </li>
            ))}
          </ul>

          <Card className="hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    {tableColumns.map((column) => (
                      <TableHead key={column.name}>{column.name}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.id}>
                      {tableColumns.map((column) => (
                        <TableCell key={column.name}>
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
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        </>
      )}
    </section>
  );
}

export function EntityRowView({
  entity,
  row,
  links,
}: {
  entity: EntityRecord;
  row: RowRecord;
  links: LinkRecord[];
}) {
  const outgoingLinks = links.filter((link) => link.source === entity.name);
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
                  {index > 0 ? <div className="h-px bg-border" /> : null}
                  <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <ColumnTypeIcon type={column.type} />
                      <p className="m-0 text-sm font-medium">{column.name}</p>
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

export function AutomationsIndexHeader() {
  return (
    <div className="space-y-2">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">Automations</h1>
      <p className="m-0 text-sm text-muted-foreground">
        Event-driven workflows that react to ontology row changes with agents, row actions, and
        webhooks.
      </p>
    </div>
  );
}

type AutomationListItem = {
  id: number;
  name: string;
  description: string | null;
  enabled: boolean;
  definition: AutomationDefinition;
  updatedAt: Date;
};

export function AutomationsIndexView({ automations }: { automations: AutomationListItem[] }) {
  return (
    <ExploreShell>
      <div className="space-y-5">
        <AutomationsIndexHeader />

        {automations.length === 0 ? (
          <Card>
            <div className="flex flex-col items-center gap-3 px-5 py-8 text-center">
              <Workflow className="size-8 text-muted-foreground" aria-hidden />
              <p className="m-0 text-sm text-muted-foreground">
                No automations yet. Ask chat to create one, or use the API to define triggers and
                steps.
              </p>
              <Link to="/" className={cn(buttonVariants())}>
                Open chat
              </Link>
            </div>
          </Card>
        ) : (
          <ul className="m-0 divide-y divide-border rounded-xl border border-border p-0">
            {automations.map((automation) => (
              <li key={automation.id}>
                <Link
                  to="/automations/$id"
                  params={{ id: String(automation.id) }}
                  className="block px-4 py-4 no-underline transition-colors hover:bg-muted/40"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="m-0 truncate font-heading text-lg font-medium">
                          {automation.name}
                        </h2>
                        <Badge variant={automation.enabled ? "default" : "secondary"}>
                          {automation.enabled ? "Enabled" : "Disabled"}
                        </Badge>
                      </div>
                      {automation.description ? (
                        <p className="m-0 text-sm text-muted-foreground">
                          {automation.description}
                        </p>
                      ) : null}
                    </div>
                    <ArrowRight
                      className="mt-1 size-4 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                  </div>

                  <p className="m-0 mt-2 text-sm text-muted-foreground">
                    <TriggerSummary trigger={automation.definition.trigger} nestedEntityButton />
                  </p>

                  <p className="m-0 mt-2 text-xs text-muted-foreground">
                    {automation.definition.steps.length} step
                    {automation.definition.steps.length === 1 ? "" : "s"}
                    {" · "}Updated {formatEntityDate(automation.updatedAt)}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ExploreShell>
  );
}

export function AutomationDetailView({
  automation,
  backTo,
  notice,
  toolbar,
}: {
  automation: {
    id: number;
    name: string;
    description: string | null;
    enabled: boolean;
    definition: AutomationDefinition;
    createdAt: Date;
    updatedAt: Date;
  };
  backTo: BackTo;
  notice?: ReactNode;
  toolbar?: ReactNode;
}) {
  return (
    <ExploreShell backTo={backTo}>
      <div className="space-y-6">
        <div className="space-y-2">
          <h1 className="m-0 font-heading text-[clamp(1.5rem,5vw,2.25rem)] font-semibold tracking-tight">
            {automation.name}
          </h1>
          {automation.description ? (
            <p className="m-0 text-sm text-muted-foreground">{automation.description}</p>
          ) : null}
          <p className="m-0 text-xs text-muted-foreground">
            Created {formatEntityDate(automation.createdAt)} · Updated{" "}
            {formatEntityDate(automation.updatedAt)}
          </p>
        </div>

        {notice}

        {toolbar ?? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={automation.enabled ? "default" : "outline"}
              size="sm"
              className={cn(!automation.enabled && "text-muted-foreground")}
            >
              {automation.enabled ? "Enabled" : "Disabled"}
            </Button>
            <Link
              to="/automations/$id/runs"
              params={{ id: String(automation.id) }}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              Recent runs
            </Link>
            <Button type="button" variant="destructive" size="sm">
              Delete
            </Button>
            <Button type="button" variant="outline" size="sm">
              Refresh
            </Button>
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Trigger</CardTitle>
            <CardDescription>
              <TriggerSummary trigger={automation.definition.trigger} />
            </CardDescription>
          </CardHeader>
        </Card>

        <section className="space-y-3">
          <h2 className="text-base font-medium">Steps</h2>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {automation.definition.steps.map((step) => (
              <li key={step.key}>
                <AutomationStepCard step={step} />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </ExploreShell>
  );
}

type AutomationRunItem = {
  id: number;
  status: AutomationRunStatus;
  startedAt: Date | null;
  finishedAt: Date | null;
  error: string | null;
  triggerSnapshot: OntologyEvent;
};

export function AutomationRunsView({
  automation,
  runs,
}: {
  automation: { id: number; name: string };
  runs: AutomationRunItem[];
}) {
  return (
    <ExploreShell
      backTo={{
        to: "/automations/$id",
        params: { id: String(automation.id) },
        label: `Back to ${automation.name}`,
      }}
    >
      <div className="space-y-5">
        <div className="space-y-1">
          <h1 className="m-0 font-heading text-[clamp(1.5rem,5vw,2.25rem)] font-semibold tracking-tight">
            Recent runs
          </h1>
          <p className="m-0 text-sm text-muted-foreground">{automation.name}</p>
        </div>

        {runs.length === 0 ? (
          <Card>
            <CardContent className="py-6 text-sm text-muted-foreground">
              No runs yet. Runs appear when a matching row event triggers this automation.
            </CardContent>
          </Card>
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Status</TableHead>
                    <TableHead>Started</TableHead>
                    <TableHead>Finished</TableHead>
                    <TableHead>Trigger row</TableHead>
                    <TableHead>Error</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {runs.map((run) => (
                    <TableRow key={run.id}>
                      <TableCell>
                        <Badge
                          variant={
                            run.status === "success"
                              ? "default"
                              : run.status === "failed"
                                ? "destructive"
                                : "secondary"
                          }
                        >
                          {formatRunStatusLabel(run.status)}
                        </Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {run.startedAt ? formatEntityDate(run.startedAt) : "—"}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        {run.finishedAt ? formatEntityDate(run.finishedAt) : "—"}
                      </TableCell>
                      <TableCell className="text-sm">
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <OntologyEntityButton name={run.triggerSnapshot.entity} />
                          <Link
                            to="/entities/$entity/$rowId"
                            params={{
                              entity: run.triggerSnapshot.entity,
                              rowId: String(run.triggerSnapshot.rowId),
                            }}
                            className="font-mono text-muted-foreground underline-offset-4 hover:underline"
                          >
                            #{run.triggerSnapshot.rowId}
                          </Link>
                        </span>
                      </TableCell>
                      <TableCell className="max-w-[16rem] truncate text-sm text-destructive">
                        {run.error ?? "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        )}
      </div>
    </ExploreShell>
  );
}

export function IntegrationsHeader() {
  return (
    <div className="space-y-2">
      <h1 className="font-heading text-2xl font-semibold tracking-tight">Integrations</h1>
      <p className="m-0 text-sm text-muted-foreground">
        Connect Gmail and keep email rows up to date via Gmail push notifications. New mail triggers
        a background sync instead of polling on a fixed schedule.
      </p>
    </div>
  );
}

export function IntegrationsView({
  integration,
  integrationType,
}: {
  integration: IntegrationRecord;
  integrationType: { displayName: string; description?: string };
}) {
  return (
    <ExploreShell>
      <div className="space-y-6">
        <IntegrationsHeader />

        <Card>
          <CardHeader>
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
                <Mail className="size-5" aria-hidden />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>{integrationType.displayName}</CardTitle>
                  <Badge variant="default">Connected</Badge>
                </div>
                <CardDescription>
                  {integrationType.description ??
                    "Import email messages and contacts into the ontology."}
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <dl className="m-0 grid gap-2 sm:grid-cols-2">
              <div>
                <dt className="m-0 text-xs uppercase tracking-[0.14em] text-muted-foreground">
                  Last sync
                </dt>
                <dd className="m-0 mt-1">
                  {integration.lastSyncAt
                    ? formatEntityDate(integration.lastSyncAt)
                    : "Waiting for first sync"}
                </dd>
              </div>
              <div>
                <dt className="m-0 text-xs uppercase tracking-[0.14em] text-muted-foreground">
                  Real-time sync
                </dt>
                <dd className="m-0 mt-1">
                  {integration.watchExpiration
                    ? `Inactive since ${formatEntityDate(integration.watchExpiration)}`
                    : "Not active"}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="destructive">
                <Trash2 className="size-4" aria-hidden />
                Remove
              </Button>
              <OntologyEntityButton name="email" size="sm" />
            </div>
          </CardContent>
        </Card>
      </div>
    </ExploreShell>
  );
}
