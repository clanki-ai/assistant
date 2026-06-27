import type { ModifyEntityApprovalDetails } from "#/lib/ai/tool-approval/index.ts";

import ColumnList from "./ColumnList.tsx";

type ModifyEntityApprovalDetailsProps = {
  details: ModifyEntityApprovalDetails;
};

export default function ModifyEntityApprovalDetailsView({
  details,
}: ModifyEntityApprovalDetailsProps) {
  return (
    <div className="space-y-2">
      <p className="m-0 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        New columns
      </p>
      <ColumnList columns={details.addColumns} />
    </div>
  );
}
