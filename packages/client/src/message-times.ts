import { useEffect, useState } from "react";

import type { ChatMessage } from "@clanki/contracts/chats/types";

import { formatTimeAlone } from "./format-time.ts";

type Timed = Pick<ChatMessage, "createdAt">;

const PAUSE_MS = 60 * 60 * 1_000;

/** For above a message that begins a new day, or comes after a pause. Null for any other. */
export function getTimeHeading(
  { createdAt }: Timed,
  previous: Timed | null | undefined,
  now: Date,
): string | null {
  if (!createdAt) {
    return null;
  }
  const before = previous?.createdAt;
  const isSameTalk =
    before !== undefined &&
    before.toDateString() === createdAt.toDateString() &&
    createdAt.getTime() - before.getTime() < PAUSE_MS;
  return isSameTalk ? null : formatTimeAlone(createdAt, now);
}

const CHECK_MS = 60_000;

/** Changes only when a new day begins, because "today" is wrong from then on. */
export function useToday(): Date {
  const [today, setToday] = useState(() => new Date());
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- follows the clock
  useEffect(() => {
    // Not one timer until midnight, which stands still while the device sleeps.
    const interval = setInterval(() => {
      const now = new Date();
      setToday((current) => (current.toDateString() === now.toDateString() ? current : now));
    }, CHECK_MS);
    return () => clearInterval(interval);
  }, []);
  return today;
}
