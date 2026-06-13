import { createServerFn } from "@tanstack/react-start";
import { getRequest, getRequestHeaders } from "@tanstack/react-start/server";

import {
  PRODUCTION_AUTH_URL,
  getRequestHostname,
  isAllowedPostLoginRedirect,
  isPreviewHostname,
} from "#/lib/auth-config.ts";
import { getAuth } from "#/lib/auth.ts";

type LoginGuardInput = {
  redirect?: string;
};

type RouteGuardResult =
  | { action: "continue" }
  | { action: "redirect"; href: string }
  | { action: "redirect"; to: "/" };

export const getSession = createServerFn({ method: "GET" }).handler(async () => {
  const headers = getRequestHeaders();
  return getAuth().api.getSession({ headers });
});

export const ensureSession = createServerFn({ method: "GET" }).handler(async () => {
  const headers = getRequestHeaders();
  const session = await getAuth().api.getSession({ headers });

  if (!session) {
    throw new Error("Unauthorized");
  }

  return session;
});

export const resolveLoginGuard = createServerFn({ method: "GET" })
  .validator((data: LoginGuardInput) => data)
  .handler(async ({ data }): Promise<RouteGuardResult> => {
    const request = getRequest();
    const hostname = getRequestHostname(request);

    if (isPreviewHostname(hostname)) {
      return { action: "redirect", href: `${PRODUCTION_AUTH_URL}/login` };
    }

    const session = await getAuth().api.getSession({ headers: getRequestHeaders() });

    if (session) {
      if (data.redirect && isAllowedPostLoginRedirect(data.redirect)) {
        return { action: "redirect", href: data.redirect };
      }

      return { action: "redirect", to: "/" };
    }

    return { action: "continue" };
  });

type AuthenticatedGuardInput = {
  locationHref: string;
};

export const resolveAuthenticatedGuard = createServerFn({ method: "GET" })
  .validator((data: AuthenticatedGuardInput) => data)
  .handler(async ({ data }): Promise<RouteGuardResult> => {
    const request = getRequest();
    const hostname = getRequestHostname(request);

    if (isPreviewHostname(hostname)) {
      return { action: "redirect", href: `${PRODUCTION_AUTH_URL}/login` };
    }

    const session = await getAuth().api.getSession({ headers: getRequestHeaders() });

    if (!session) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("redirect", data.locationHref);
      return { action: "redirect", href: loginUrl.toString() };
    }

    return { action: "continue" };
  });
