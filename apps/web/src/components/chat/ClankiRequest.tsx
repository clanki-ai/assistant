import { type ReactNode, type RefCallback, use } from "react";

import { CurrentRequestContext, useIsCurrentRequest } from "@clanki/client/current-request";
import { ClankiFace } from "#/components/ClankiFace.tsx";

import { WatchRequestContext } from "./request-context.ts";

type RequestsProps = {
  /** Of `findCurrentRequest`. */
  current: string | null;
  watch: RefCallback<HTMLElement>;
  children: ReactNode;
};

export const Requests = ({ current, watch, children }: RequestsProps) => (
  <CurrentRequestContext value={current}>
    <WatchRequestContext value={watch}>{children}</WatchRequestContext>
  </CurrentRequestContext>
);

/** What the user can decide. Clanki stands with its lamp lit next to the first that it waits for. */
export function ClankiRequest({ id, children }: { id: string; children: ReactNode }) {
  const isCurrent = useIsCurrentRequest(id);
  const watch = use(WatchRequestContext);
  return (
    <div ref={isCurrent ? watch : null} className="my-1 flex w-full items-start gap-3">
      <div className="size-14 shrink-0">
        {isCurrent ? <ClankiFace size={56} state="still" /> : null}
      </div>
      <div className={`min-w-0 flex-1 ${isCurrent ? "clanki-request" : "clanki-later-request"}`}>
        {children}
      </div>
    </div>
  );
}
