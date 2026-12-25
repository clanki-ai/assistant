import type { CreateEntityApprovalDetails } from "#/lib/ai/tool-approval/index.ts";

import ColumnList from "./ColumnList.tsx";

type CreateEntityApprovalDetailsProps = {
  details: CreateEntityApprovalDetails;
};

export default function CreateEntityApprovalDetailsView({
  details,
}: CreateEntityApprovalDetailsProps) {
  if (details.columns.length === 0) {
    return (
      <p className="m-0 text-sm text-muted-foreground">
        Only the default <span className="font-medium text-foreground">id</span> column will be
        created.
      </p>
    );
  }

  return (
    <div className="space-y-2">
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
