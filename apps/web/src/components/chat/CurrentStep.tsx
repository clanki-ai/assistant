import { useSteadyText } from "@clanki/client/steady-text";

import { ActivityDot } from "./ActivityDot.tsx";

export function CurrentStep({ step }: { step: string }) {
  return (
    <p
      role="status"
      className="m-0 flex max-w-full items-center gap-2 px-4 py-1 text-sm text-muted-foreground"
    >
      <ActivityDot isWorking />
      <span className="min-w-0 truncate">{useSteadyText(step)}</span>
    </p>
  );
}
