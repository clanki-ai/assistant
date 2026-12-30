import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { describeColumnType, getShownColumns } from "@clanki/client/data/entities";
import { toReadableName } from "@clanki/contracts/names";
import type { entityRecordSchema, linkRecordSchema } from "@clanki/contracts/ontology/types";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

type TableDetailsProps = {
  entity: typeof entityRecordSchema.Type;
  links: ReadonlyArray<typeof linkRecordSchema.Type>;
  onFollowLink?: (() => void) | undefined;
};

function TableDetails({ entity, links, onFollowLink }: TableDetailsProps) {
  const columns = getShownColumns(entity, links);
  const incomingLinks = links.filter(({ target }) => target === entity.name);

  return (
    <>
      {columns.length === 0 ? (
        <p className="text-sm text-muted-foreground">No columns yet.</p>
      ) : (
        <Facts title="Columns">
          {columns.map((column) => (
            <Fact
              key={column.name}
              name={column.label}
              value={
                column.target === null ? (
                  describeColumnType(column)
                ) : (
                  <TableLink name={column.target} onClick={onFollowLink}>
                    {describeColumnType(column)}
                  </TableLink>
                )
              }
              description={column.description}
            />
          ))}
        </Facts>
      )}
      {incomingLinks.length > 0 ? (
        <Facts title="Linked from">
          {incomingLinks.map(({ id, source, linkName }) => (
            <Fact
              key={id}
              name={
                <TableLink name={source} onClick={onFollowLink}>
                  {toReadableName(source)}
                </TableLink>
              }
              value={`Column ${toReadableName(linkName)}`}
            />
          ))}
        </Facts>
      ) : null}
      <p className="text-xs text-muted-foreground">Created {formatEntityDate(entity.createdAt)}</p>
    </>
  );
}

type AboutTableProps = Omit<TableDetailsProps, "onFollowLink">;

/** Beside the items. */
export function AboutTablePanel(props: AboutTableProps) {
  return (
    <aside
      aria-label="About this table"
      className="sticky top-0 flex h-dvh w-80 shrink-0 flex-col gap-6 overflow-y-auto border-l border-border bg-sidebar px-4 py-5"
    >
      <TableDetails {...props} />
    </aside>
  );
}

/** Over the items, for a screen without room for both. */
export function AboutTableDialog({
  isOpen,
  onClose,
  ...props
}: AboutTableProps & { isOpen: boolean; onClose: () => void }) {
  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-lg">
        <DialogTitle className="pr-10">About this table</DialogTitle>
        <div className="-mx-6 -mb-6 flex min-h-0 flex-col gap-6 overflow-y-auto px-6 pb-6">
          <TableDetails {...props} onFollowLink={onClose} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Facts({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="font-heading font-medium">{title}</h3>
      <ul className="mt-1 divide-y divide-border text-sm">{children}</ul>
    </section>
  );
}

type FactProps = { name: ReactNode; value: ReactNode; description?: string | null };

function Fact({ name, value, description }: FactProps) {
  return (
    <li className="py-2.5">
      <div className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 font-medium wrap-anywhere">{name}</span>
        <span className="max-w-1/2 text-right text-muted-foreground wrap-anywhere">{value}</span>
      </div>
      {description ? (
        <p className="mt-0.5 text-muted-foreground wrap-anywhere">{description}</p>
      ) : null}
    </li>
  );
}

type TableLinkProps = { name: string; onClick: (() => void) | undefined; children: string };

function TableLink({ name, onClick, children }: TableLinkProps) {
  return (
    <Link
      to="/data/$entity"
      params={{ entity: name }}
      onClick={onClick}
      className="touch-target font-medium text-foreground underline decoration-ring underline-offset-4 hover:decoration-foreground"
    >
      {children}
    </Link>
  );
}
