import * as Effect from "effect/Effect";

import type { AppConfig } from "#/config/index.ts";
import { apiNoContent, apiSuccess, readSmallBody } from "#/lib/api/response.ts";
import { credentialSchema } from "@clanki/contracts/api/schemas";
import { AppError } from "@clanki/contracts/errors";
import { isTunnelled } from "#/lib/auth-policy.ts";
import { sendToPhones } from "#/lib/notifications.ts";
import { CLIENT_IP_HEADER } from "#/lib/request-guard.ts";
import { parseJsonRecord, parseOrNull } from "@clanki/contracts/parse";

import { formatSessionCookie, readSessionCookie } from "./cookie.ts";
import { countFailure } from "./limiter.ts";
import { redeemLink, type Redeemed } from "./links.ts";
import { describeDevice } from "./device.ts";
import { createSession, deleteSession, findSession } from "./sessions.ts";
import { hashSecret, matchesHash } from "./tokens.ts";

const MAX_BODY_BYTES = 1_024;

class NotJson extends AppError {
  readonly _tag = "NotJson";

  constructor() {
    super("Send JSON", "unsupported_media_type", 415);
  }
}

class NoCredential extends AppError {
  readonly _tag = "NoCredential";

  constructor() {
    super("Send either a link or a secret", "validation_error", 400);
  }
}

class SecretNotAccepted extends AppError {
  readonly _tag = "SecretNotAccepted";

  constructor() {
    super("The secret is not accepted from here", "forbidden", 403);
  }
}

class TokenForBrowser extends AppError {
  readonly _tag = "TokenForBrowser";

  constructor() {
    super("Only the apps can ask for a token", "forbidden", 403);
  }
}

class AppsOnly extends AppError {
  readonly _tag = "AppsOnly";

  constructor() {
    super("Only the apps can sign in through Connect", "forbidden", 403);
  }
}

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

type ExchangeOptions = {
  auth: Pick<AppConfig["auth"], "baseUrl" | "trustedOrigins">;
  getLocalSecret: () => string;
};

/** Run it as `uninterruptible`: cut off after the link is used, nobody would get in with that. */
export const exchangeForSession = Effect.fnUntraced(function* (
  request: Request,
  { auth, getLocalSecret }: ExchangeOptions,
) {
  // A web page cannot send this type to another site without asking, which is refused.
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") {
    return yield* Effect.fail(new NotJson());
  }
  // The only wait for the sender, which the server must not wait for when it stops.
  const body = yield* Effect.interruptible(readSmallBody(request, MAX_BODY_BYTES));
  const credential = parseOrNull(credentialSchema, parseJsonRecord(body));
  if (!credential) {
    return yield* Effect.fail(new NoCredential());
  }
  const usesSecret = "secret" in credential;
  if (usesSecret && !maySendSecret(request, auth.baseUrl)) {
    return yield* Effect.fail(new SecretNotAccepted());
  }
  const app = "link" in credential ? credential.app : undefined;
  if (app && isFromBrowser(request)) {
    // A script could read the token, unlike the cookie. Before the check, so that the link still works.
    return yield* Effect.fail(new TokenForBrowser());
  }

  if (!app && isTunnelled(request)) {
    return yield* Effect.fail(new AppsOnly());
  }

  // Both checks with their type, because an effect that did not run would count as true.
  const isSecret: boolean =
    "secret" in credential && matchesHash(credential.secret, hashSecret(getLocalSecret()));
  const redeemed: Redeemed | null =
    "link" in credential ? yield* redeemLink(credential.link) : null;
  if (!isSecret && !redeemed) {
    // After the check, or any page could lock out the owner by sending wrong links.
    const address = request.headers.get(CLIENT_IP_HEADER) ?? "unknown";
    const mayTryAgain: boolean = yield* countFailure(
      `${usesSecret ? "secret" : "link"} ${address}`,
    );
    return yield* Effect.fail(mayTryAgain ? new WrongCredential() : new TooManyAttempts());
  }

  // Before the new device can turn on notifications. A guest only sees what the owner shared.
  if (redeemed?.memberId === null) {
    yield* sendToPhones({ about: "device" });
  }

  if (app) {
    return apiSuccess({ token: yield* createSession("app", app, redeemed) }, 200);
  }

  const previous = yield* findSession(readSessionCookie(request, auth.trustedOrigins), "cookie");
  const token = yield* createSession(
    usesSecret ? "desktop" : "browser",
    describeDevice(request.headers.get("user-agent")),
    redeemed,
  );
  if (previous) {
    yield* deleteSession(previous.id);
  }
  return apiNoContent({
    "set-cookie": formatSessionCookie(request, auth.trustedOrigins, token),
  });
});

/** Browsers mark every request that can open a session with at least one of these. */
function isFromBrowser({ headers }: Request): boolean {
  return headers.has("origin") || headers.has("sec-fetch-site");
}

/** `tailscale serve` keeps the host, so a request from another computer can name this one. */
const FORWARDING_HEADER = /^(?:forwarded|via|x-forwarded-.+|x-real-ip|tailscale-.+)$/;

/** Not from a web page, nor through a proxy or an address that was only added as trusted. */
function maySendSecret(request: Request, baseUrl: string): boolean {
  const { host, hostname } = new URL(request.url);
  return (
    !isFromBrowser(request) &&
    ![...request.headers.keys()].some((name) => FORWARDING_HEADER.test(name)) &&
    (hostname === "127.0.0.1" || host === new URL(baseUrl).host)
  );
}
