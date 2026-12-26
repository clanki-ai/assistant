import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { phoneAddressApi } from "@clanki/contracts/api/endpoints";

import { getConfig } from "#/config/index.ts";
import { runAuthenticatedApiEffect, runDesktopApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { getPhoneAddress, savePhoneAddress } from "#/lib/auth/phone-address.ts";
import { attempt } from "@clanki/contracts/effect";

const MAX_BODY_BYTES = 1_024;

const answer = Effect.map(getPhoneAddress, (address) =>
  apiSuccess({ address, port: getConfig().port }),
);

export const phoneAddressRoute = defineRoute(phoneAddressApi, {
  GET: ({ request }) => runAuthenticatedApiEffect(request, () => answer),
  /** Makes the address a trusted origin, so only the desktop app may. */
  PUT: ({ request, readBody }) =>
    runDesktopApiEffect(request, () =>
      Effect.gen(function* () {
        const { address } = yield* attempt(() => readBody(MAX_BODY_BYTES));
        yield* savePhoneAddress(address);
        return yield* answer;
      }),
    ),
});
