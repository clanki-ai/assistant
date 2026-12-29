import { defineRoute } from "#/api/route.ts";
import { diskSpaceApi } from "@clanki/contracts/api/endpoints";

import { readDiskSpace } from "#/lib/disk-space.ts";

export const diskSpaceRoute = defineRoute(diskSpaceApi, {
  GET: () => readDiskSpace,
});
