import type { CreateEntityApprovalDetails } from "#/lib/ai/tool-approval/index.ts";

import ColumnList from "./ColumnList.tsx";

type CreateEntityApprovalDetailsProps = {
  details: CreateEntityApprovalDetails;
};

export default function CreateEntityApprovalDetailsView({
  details,
}: CreateEntityApprovalDetailsProps) {
  const description = details.description ? (
    <p className="m-0 text-sm text-muted-foreground">{details.description}</p>
  ) : null;

  if (details.columns.length === 0) {
    return (
      <div className="space-y-2">
        {description}
        <p className="m-0 text-sm text-muted-foreground">
          Only the default <span className="font-medium text-foreground">id</span> column will be
          created.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {description}
      <p className="m-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        Columns
      </p>
      <ColumnList columns={details.columns} />
      <p className="m-0 text-xs text-muted-foreground">
        Plus the default <span className="font-medium text-foreground">id</span> integer column.
      </p>
    </div>
  );
}
