import type { ErrorEvent } from "@sentry/node";

import { isAccessPath } from "#/lib/auth-policy.ts";

/**
 * Keeps what opens Clanki out of error reports from the server. Sentry adds the request to them, with
 * its cookies and body.
 */
export function withoutAccess(event: ErrorEvent): ErrorEvent {
  const { request } = event;
  if (!request) {
    return event;
  }
  const url = URL.parse(request.url ?? "");
  if (!url || isAccessPath(url.pathname)) {
    return {
      ...event,
      request: { method: request.method, url: url ? url.origin + url.pathname : undefined },
    };
  }
  const { cookies: _cookies, headers = {}, ...rest } = request;
  const { cookie: _cookie, ...otherHeaders } = headers;
  return { ...event, request: { ...rest, headers: otherHeaders } };
}
