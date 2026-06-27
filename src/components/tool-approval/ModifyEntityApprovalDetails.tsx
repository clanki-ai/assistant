import type { ModifyEntityApprovalDetails } from "#/lib/ai/tool-approval/index.ts";

import ColumnList from "./ColumnList.tsx";

type ModifyEntityApprovalDetailsProps = {
  details: ModifyEntityApprovalDetails;
};

export default function ModifyEntityApprovalDetailsView({
  details,
}: ModifyEntityApprovalDetailsProps) {
  return (
    <div className="space-y-3">
      {details.description !== undefined ? (
        <div className="space-y-1">
          <p className="m-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Description
          </p>
          <p className="m-0 text-sm text-muted-foreground">
            {details.description ?? <span className="italic">Clear description</span>}
          </p>
        </div>
      ) : null}

      {details.addColumns.length > 0 ? (
        <div className="space-y-2">
          <p className="m-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            New columns
          </p>
          <ColumnList columns={details.addColumns} />
        </div>
      ) : null}

      {details.setColumnDescriptions.length > 0 ? (
        <div className="space-y-2">
          <p className="m-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Column descriptions
          </p>
          <ul className="m-0 list-none space-y-1.5 p-0">
            {details.setColumnDescriptions.map((entry) => (
              <li key={entry.name} className="rounded-lg bg-muted/60 px-3 py-2">
                <span className="block font-medium text-foreground">{entry.name}</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {entry.description ?? <span className="italic">Clear description</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
