import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { pairingLinksApi } from "@clanki/contracts/api/endpoints";

import { runAppApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { createOneTimeLink, PAIRING_LINK_LIFETIME_MINUTES } from "#/lib/auth/links.ts";
import { isConnectOn } from "#/lib/connect/devices.ts";
import { createConnectLink } from "#/lib/connect/link.ts";
import { getPhoneAddress } from "#/lib/auth/phone-address.ts";
import { AppError } from "@clanki/contracts/errors";

class NotReachable extends AppError {
  readonly _tag = "NotReachable";

  constructor() {
    super("Turn on Tailscale or Connect first", "not_reachable", 409);
  }
}

export const pairingLinksRoute = defineRoute(pairingLinksApi, {
  /**
   * Also for the apps on other devices, because a server without a screen has no other way. They see all
   * data already. Never has the address of the request, which a phone cannot open.
   */
  POST: ({ request }) =>
    runAppApiEffect(request, () =>
      Effect.gen(function* () {
        if (yield* isConnectOn) {
          return apiSuccess(yield* createConnectLink);
        }
        const address = (yield* getPhoneAddress) ?? (yield* Effect.fail(new NotReachable()));
        return apiSuccess(yield* createOneTimeLink(address, PAIRING_LINK_LIFETIME_MINUTES));
      }),
    ),
});
