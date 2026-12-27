import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { pairingLinksApi } from "@clanki/contracts/api/endpoints";

import { runDesktopApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { createOneTimeLink, PAIRING_LINK_LIFETIME_MINUTES } from "#/lib/auth/links.ts";
import { isConnectOn } from "#/lib/connect/devices.ts";
import { createConnectLink } from "#/lib/connect/link.ts";
import { getPhoneAddress } from "#/lib/auth/phone-address.ts";
import { AppError } from "@clanki/contracts/errors";

class NoPhoneAddress extends AppError {
  readonly _tag = "NoPhoneAddress";

  constructor() {
    super("Enter the address for phones first", "no_phone_address", 409);
  }
}

export const pairingLinksRoute = defineRoute(pairingLinksApi, {
  /** Never has the address of the request, which a phone cannot open. */
  POST: ({ request }) =>
    runDesktopApiEffect(request, () =>
      Effect.gen(function* () {
        if (yield* isConnectOn) {
          return apiSuccess(yield* createConnectLink);
        }
        const address = (yield* getPhoneAddress) ?? (yield* Effect.fail(new NoPhoneAddress()));
        return apiSuccess(yield* createOneTimeLink(address, PAIRING_LINK_LIFETIME_MINUTES));
      }),
    ),
});
