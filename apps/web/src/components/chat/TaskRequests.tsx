import type { Approvals } from "@clanki/client/approvals";
import type { Task } from "@clanki/contracts/chats/tasks";
import { ToolApprovalCard } from "#/components/tool-approval/ToolApprovalCard.tsx";

import { QuestionCard } from "./QuestionCard.tsx";

/** What a background task asks. The user answers here, and never has to open the task. */
export function TaskRequests({
  task: { id, title, requests },
  approvals,
}: {
  task: Task;
  approvals: Approvals;
}) {
  return (
    <section aria-label={`Background task: ${title}`} className="flex w-full flex-col gap-1">
      <p className="m-0 px-1 text-xs wrap-anywhere text-muted-foreground md:px-4">
        Background task: {title}
      </p>
      {requests.map((request) =>
        request.type === "question" ? (
          <QuestionCard key={request.id} chatId={id} part={request} />
        ) : (
          <ToolApprovalCard key={request.id} chatId={id} call={request} approvals={approvals} />
        ),
      )}
    </section>
  );
}
