import { useEffect, useState } from "react";

const MIN_SHOWN_MS = 1_000;

/** Keeps each text long enough to read, and skips those that are over by then. */
export function useSteadyText(text: string): string {
  const [shown, setShown] = useState(() => ({ text, since: Date.now() }));
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- waits for the time to pass
  useEffect(() => {
    if (text === shown.text) {
      return;
    }
    const timeout = setTimeout(
      () => setShown({ text, since: Date.now() }),
      shown.since + MIN_SHOWN_MS - Date.now(),
    );
    return () => clearTimeout(timeout);
  }, [text, shown]);
  return shown.text;
}
