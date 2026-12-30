import type { MessageItem } from "@clanki/client/message-items";
import { useSteadyText } from "@clanki/client/steady-text";
import { Fold } from "#/components/tool-approval/ApprovalBlocks.tsx";

import { ActivityDot } from "./ActivityDot.tsx";

export function CurrentStep({ step }: { step: string }) {
  return (
    <p
      role="status"
      className="m-0 flex max-w-full items-center gap-2 px-1 py-1 text-sm text-muted-foreground md:px-4"
    >
      <ActivityDot isWorking />
      <span className="min-w-0 truncate">{useSteadyText(step)}</span>
    </p>
  );
}

export function StepsTaken({
  steps,
}: Pick<Extract<MessageItem, { type: "steps-taken" }>, "steps">) {
  return (
    <div className="flex max-w-full flex-col gap-1.5 px-1 text-sm text-muted-foreground md:px-4">
      <Fold title="What I did">
        <ul className="m-0 list-disc space-y-1 pl-4">
          {steps.map(({ id, label }) => (
            <li key={id} className="wrap-anywhere">
              {label}
            </li>
          ))}
        </ul>
      </Fold>
    </div>
  );
}
