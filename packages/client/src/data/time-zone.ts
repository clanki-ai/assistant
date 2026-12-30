import { timeZoneApi } from "@clanki/contracts/api/endpoints";

import { defineQuery, optimistic } from "../cache.ts";
import { request } from "../request.ts";

export const timeZoneQuery = defineQuery(() => ({ load: request(timeZoneApi, "GET") }));

export const chooseTimeZone = (chosen: string | null) =>
  optimistic(
    timeZoneQuery(),
    (timeZone) => ({ ...timeZone, chosen }),
    request(timeZoneApi, "PUT", { body: { chosen } }),
  );
