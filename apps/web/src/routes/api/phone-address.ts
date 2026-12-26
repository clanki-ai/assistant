import { createFileRoute } from "@tanstack/react-router";

import { getConfig } from "#/config/index.ts";
import { runAuthenticatedApiHandler, runDesktopApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess, parseApiBody } from "#/lib/api/response.ts";
import { getPhoneAddress, savePhoneAddress } from "#/lib/auth/phone-address.ts";
import { savePhoneAddressSchema } from "@clanki/contracts/api/devices";
import { getDb } from "@clanki/db";

const MAX_BODY_BYTES = 1_024;

function answer() {
  return apiSuccess({ address: getPhoneAddress(), port: getConfig().port });
}

export const Route = createFileRoute("/api/phone-address")({
  server: {
    handlers: {
      GET: ({ request }) => runAuthenticatedApiHandler(request, () => Promise.resolve(answer())),
      /** Makes the address a trusted origin, so only the desktop app may. */
      PUT: ({ request }) =>
        runDesktopApiHandler(request, async () => {
          const { address } = await parseApiBody(
            request,
            savePhoneAddressSchema,
            undefined,
            MAX_BODY_BYTES,
          );
          await savePhoneAddress(getDb(), address);
          return answer();
        }),
    },
  },
});
