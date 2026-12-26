import { defineRoute } from "#/api/route.ts";
import { phoneAddressApi } from "@clanki/contracts/api/endpoints";

import { getConfig } from "#/config/index.ts";
import { runAuthenticatedApiHandler, runDesktopApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { getPhoneAddress, savePhoneAddress } from "#/lib/auth/phone-address.ts";
import { getDb } from "@clanki/db";

const MAX_BODY_BYTES = 1_024;

function answer() {
  return apiSuccess({ address: getPhoneAddress(), port: getConfig().port });
}

export const phoneAddressRoute = defineRoute(phoneAddressApi, {
  GET: ({ request }) => runAuthenticatedApiHandler(request, () => Promise.resolve(answer())),
  /** Makes the address a trusted origin, so only the desktop app may. */
  PUT: ({ request, readBody }) =>
    runDesktopApiHandler(request, async () => {
      const { address } = await readBody(MAX_BODY_BYTES);
      await savePhoneAddress(getDb(), address);
      return answer();
    }),
});
