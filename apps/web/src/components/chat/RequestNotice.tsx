import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Above the message field, about what Clanki asks. In the place of its card, it is as yellow. */
export function RequestNotice({
  isCurrent,
  children,
}: {
  isCurrent: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 px-4 text-sm",
        isCurrent && "clanki-request rounded-xl bg-attention py-2",
      )}
    >
      {children}
    </div>
  );
}
