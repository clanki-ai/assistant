import * as Effect from "effect/Effect";

import { timeZoneApi, timeZoneChoicesApi } from "@clanki/contracts/api/endpoints";

import { defineQuery, optimistic, preload } from "../cache.ts";
import { request } from "../request.ts";

export const timeZoneQuery = defineQuery(() => ({
  load: request(timeZoneApi, "GET"),
  saved: { name: "time-zone", schema: timeZoneApi.endpoints.GET.data },
}));

export const timeZoneChoicesQuery = defineQuery(() => ({
  load: request(timeZoneChoicesApi, "GET"),
}));

/** Null follows the computer that runs Clanki. */
export const getTimeZoneLabel = (zone: string | null) => zone?.replaceAll("_", " ") ?? "Automatic";

/** What the choice means. */
export const describeTimeZone = ({
  chosen,
  automatic,
}: typeof timeZoneApi.endpoints.GET.data.Type) =>
  chosen === null
    ? `That of the computer that runs Clanki: ${getTimeZoneLabel(automatic)}.`
    : "For your tasks, your calendar and the web pages that Clanki reads.";

/** Without it times are in the time zone of this device, so a failure stops nothing. */
export const preloadTimeZone = preload(timeZoneQuery()).pipe(
  Effect.catchTag(["Unreachable", "Refused"], () => Effect.void),
);

/** The one that counts. Undefined while it is not loaded. */
export const getUserTimeZone = (data: typeof timeZoneApi.endpoints.GET.data.Type | undefined) =>
  data?.chosen ?? data?.automatic;

export const chooseTimeZone = (chosen: string | null) =>
  optimistic(
    timeZoneQuery(),
    (timeZone) => ({ ...timeZone, chosen }),
    request(timeZoneApi, "PUT", { body: { chosen } }),
  );
