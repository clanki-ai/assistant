import { z } from "zod";

import type { AppConfig } from "#/config/index.ts";
import type { Database } from "@clanki/db";
import { readSmallBody } from "#/lib/api/response.ts";
import { AppError } from "@clanki/contracts/errors";
import { CLIENT_IP_HEADER } from "#/lib/request-guard.ts";
import { parseJsonRecord } from "@clanki/contracts/zod/json";

import { formatSessionCookie, readSessionCookie } from "./cookie.ts";
import type { createFailureLimiter } from "./limiter.ts";
import { redeemLink } from "./links.ts";
import { describeDevice } from "./device.ts";
import { createSession, deleteSession, findSession } from "./sessions.ts";
import { hashSecret, matchesHash } from "./tokens.ts";

const MAX_BODY_BYTES = 1_024;

const credentialSchema = z.union([
  z.strictObject({
    link: z.string(),
    /** Only the phone app says this. A fixed list, because the devices list shows it. */
    app: z.enum(["iPhone", "iPad"]).optional(),
  }),
  z.strictObject({ secret: z.string() }),
]);

type ExchangeOptions = {
  db: Database;
  auth: AppConfig["auth"];
  /** Reads what the desktop app also reads from the data folder. */
  getLocalSecret: () => string;
  limiter: ReturnType<typeof createFailureLimiter>;
};

/**
 * Trades a one-time link, or the local secret, for a session. The answer sets the cookie that holds
 * it, or gives the phone app its token. This is the only way in. It replaces the session of a browser.
 */
export async function exchangeForSession(
  request: Request,
  { db, auth, getLocalSecret, limiter }: ExchangeOptions,
): Promise<Response> {
  // A web page cannot send this type to another site without asking, which is refused.
  if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") {
    throw new AppError("Send JSON", "unsupported_media_type", 415);
  }
  const credential = credentialSchema.safeParse(
    parseJsonRecord(await readSmallBody(request, MAX_BODY_BYTES)),
  );
  if (!credential.success) {
    throw new AppError("Send either a link or a secret", "validation_error", 400);
  }
  const usesSecret = "secret" in credential.data;
  if (usesSecret && !maySendSecret(request, auth.baseUrl)) {
    throw new AppError("The secret is not accepted from here", "forbidden", 403);
  }
  const app = "link" in credential.data ? credential.data.app : undefined;
  if (app && isFromBrowser(request)) {
    // A script could read the token, unlike the cookie. Before the check, so that the link still works.
    throw new AppError("Only the phone app can ask for a token", "forbidden", 403);
  }

  const isValid =
    "secret" in credential.data
      ? matchesHash(credential.data.secret, hashSecret(getLocalSecret()))
      : await redeemLink(db, credential.data.link);
  if (!isValid) {
    // After the check, or any page could lock out the owner by sending wrong links.
    const address = request.headers.get(CLIENT_IP_HEADER) ?? "unknown";
    if (!limiter.countFailure(`${usesSecret ? "secret" : "link"} ${address}`)) {
      throw new AppError("Too many attempts. Try again in a minute.", "rate_limited", 429);
    }
    throw new AppError("This link has expired or was used already.", "unauthorized", 401);
  }

  if (app) {
    const token = await createSession(db, "app", app);
    return Response.json({ data: { token } }, { headers: { "cache-control": "no-store" } });
  }

  const cookie = readSessionCookie(request, auth.trustedOrigins) ?? "";
  const previous = await findSession(db, cookie, "cookie");
  const token = await createSession(
    db,
    usesSecret ? "desktop" : "browser",
    describeDevice(request.headers.get("user-agent")),
  );
  if (previous) {
    await deleteSession(db, previous.id);
  }
  return new Response(null, {
    status: 204,
    headers: { "set-cookie": formatSessionCookie(request, auth.trustedOrigins, token) },
  });
}

/** Browsers mark every request that can open a session with at least one of these. */
function isFromBrowser({ headers }: Request): boolean {
  return headers.has("origin") || headers.has("sec-fetch-site");
}

/**
 * What proxies add. `tailscale serve` passes the host of the request on as it is, so a request from
 * another computer can name this one.
 */
const FORWARDING_HEADER = /^(?:forwarded|via|x-forwarded-.+|x-real-ip|tailscale-.+)$/;

/**
 * Only from this computer. Not from a web page, which browsers mark, nor through a proxy or an
 * address that was only added as trusted.
 */
function maySendSecret(request: Request, baseUrl: string): boolean {
  const { host, hostname } = new URL(request.url);
  return (
    !isFromBrowser(request) &&
    ![...request.headers.keys()].some((name) => FORWARDING_HEADER.test(name)) &&
    (hostname === "127.0.0.1" || host === new URL(baseUrl).host)
  );
}
