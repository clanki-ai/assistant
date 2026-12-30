import * as Effect from "effect/Effect";

import type { Credential } from "@clanki/contracts/api/schemas";
import { AppError } from "@clanki/contracts/errors";

import { formatSessionCookie, readSessionCookie } from "./cookie.ts";
import { describeDevice } from "./device.ts";
import { countFailure } from "./limiter.ts";
import { redeemLink, type Redeemed } from "./links.ts";
import { createSession, deleteSession, findSession, type Session } from "./sessions.ts";
import { hashSecret, matchesHash } from "./tokens.ts";

class WrongCredential extends AppError {
  readonly _tag = "WrongCredential";

  constructor() {
    super("This link has expired or was used already.", "unauthorized", 401);
  }
}

class TooManyAttempts extends AppError {
  readonly _tag = "TooManyAttempts";

  constructor() {
    super("Too many attempts. Try again in a minute.", "rate_limited", 429);
  }
}

/** Uses up a link, and answers with what it was for. Null for the local secret. */
export const redeemCredential = Effect.fnUntraced(function* (
  credential: Credential,
  { address, getLocalSecret }: { address: string; getLocalSecret: () => string },
) {
  // Both checks with their type, because an effect that did not run would count as true.
  const isSecret: boolean =
    "secret" in credential && matchesHash(credential.secret, hashSecret(getLocalSecret()));
  const redeemed: Redeemed | null =
    "link" in credential ? yield* redeemLink(credential.link) : null;
  if (!isSecret && !redeemed) {
    // After the check, or any page could lock out the owner by sending wrong links.
    const mayTryAgain: boolean = yield* countFailure(
      `${"secret" in credential ? "secret" : "link"} ${address}`,
    );
    return yield* Effect.fail(mayTryAgain ? new WrongCredential() : new TooManyAttempts());
  }
  return redeemed;
});

/**
 * An app gets a token to keep. A browser and the desktop app get a cookie, and the session that they had
 * ends.
 */
export const openSession = Effect.fnUntraced(function* (
  request: Request,
  trustedOrigins: string[],
  opener: { app: string } | { kind: Exclude<Session["kind"], "app"> },
  redeemed: Redeemed | null,
) {
  if ("app" in opener) {
    return { token: yield* createSession("app", opener.app, redeemed) };
  }
  const previous = yield* findSession(readSessionCookie(request, trustedOrigins), "cookie");
  const device = describeDevice(request.headers.get("user-agent"));
  const token = yield* createSession(opener.kind, device, redeemed);
  if (previous) {
    yield* deleteSession(previous.id);
  }
  return { cookie: formatSessionCookie(request, trustedOrigins, token) };
});
