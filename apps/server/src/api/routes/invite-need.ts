import { defineRoute } from "#/api/route.ts";
import { inviteNeedApi } from "@clanki/contracts/api/endpoints";

import { findInviteNeed } from "#/lib/spaces/members.ts";

export const inviteNeedRoute = defineRoute(inviteNeedApi, {
  GET: () => findInviteNeed,
});
