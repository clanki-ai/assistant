import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { sessionApi } from "@clanki/contracts/api/endpoints";
import { API_VERSION } from "@clanki/contracts/api/schemas";
import { AppError } from "@clanki/contracts/errors";

import { getConfig, getLocalSecret } from "#/config/index.ts";
import { apiNoContent } from "#/lib/api/response.ts";
import { getSessionFromRequest, type Session, signOut } from "#/lib/auth/index.ts";
import { exchangeForSession } from "#/api/exchange.ts";
import { getTrustedOrigins } from "#/lib/phone-address.ts";
import { describeGuest } from "#/lib/spaces/members.ts";

class NoAccessYet extends AppError {
  readonly _tag = "NoAccessYet";

  constructor() {
    super("This browser has no access yet", "unauthorized", 401);
  }
}

export const sessionRoute = defineRoute(
  sessionApi,
  {
    GET: ({ request }) =>
      Effect.gen(function* () {
        const found: Session | null = yield* getSessionFromRequest(request);
        const session: Session = found ?? (yield* Effect.fail(new NoAccessYet()));
        const guest = session.guest && (yield* describeGuest(session.guest.memberId));
        return { kind: session.kind, apiVersion: API_VERSION, ...(guest && { guest }) };
      }),
    POST: ({ request }) =>
      Effect.gen(function* () {
        const auth = { ...getConfig().auth, trustedOrigins: yield* getTrustedOrigins };
        return yield* exchangeForSession(request, { auth, getLocalSecret });
      }),
    DELETE: ({ request }) =>
      Effect.map(signOut(request), (cookie) => apiNoContent({ "set-cookie": cookie })),
  },
  { uninterruptible: ["POST"] },
);
