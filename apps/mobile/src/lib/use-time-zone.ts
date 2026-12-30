import { getUserTimeZone, timeZoneQuery } from "@clanki/client/data/time-zone";
import { useSpace } from "#/lib/connection.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

/** Of the user. A guest does not get it, and sees times in the time zone of their phone. */
export function useTimeZone(): string | undefined {
  const isGuest = useSpace() !== null;
  return getUserTimeZone(useScreenQuery(isGuest ? null : timeZoneQuery()).data);
}
