import { defineRoute } from "#/api/route.ts";
import { linksApi } from "@clanki/contracts/api/endpoints";

import { listLinks } from "@clanki/ontology/links";

export const linksRoute = defineRoute(linksApi, {
  GET: () => listLinks,
});
