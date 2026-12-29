import { defineRoute } from "#/api/route.ts";
import { connectAccountApi } from "@clanki/contracts/api/endpoints";

import { readAccountEmail } from "#/lib/connect/account.ts";
import { disconnectFromAccount, signInToConnect } from "#/lib/connect/service.ts";

export const connectAccountRoute = defineRoute(connectAccountApi, {
  GET: () => readAccountEmail,
  POST: () => signInToConnect,
  DELETE: () => disconnectFromAccount,
});
