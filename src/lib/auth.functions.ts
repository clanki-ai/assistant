import { createServerFn } from "@tanstack/react-start";
import { getRequest, getRequestHeaders } from "@tanstack/react-start/server";

import { isAllowedPostLoginRedirect } from "#/lib/auth-config.ts";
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

export const resolveLoginGuard = createServerFn({ method: "GET" })
  .validator((data: LoginGuardInput) => data)
  .handler(async ({ data }): Promise<RouteGuardResult> => {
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

type AuthenticatedSession = {
  user: {
    id: string;
    name: string;
    email: string;
    image?: string | null;
  };
  session: {
    id: string;
    userId: string;
    expiresAt: Date;
  };
};

type EnsureAuthenticatedResult =
  | { action: "redirect"; href: string }
  | {
      action: "continue";
      user: AuthenticatedSession["user"];
      session: AuthenticatedSession["session"];
    };

async function resolveAuthenticatedSession(
  locationHref: string,
): Promise<EnsureAuthenticatedResult> {
  const request = getRequest();
  const session = await getAuth().api.getSession({ headers: getRequestHeaders() });

  if (!session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", locationHref);
    return { action: "redirect", href: loginUrl.toString() };
  }

  return { action: "continue", user: session.user, session: session.session };
}

export const ensureAuthenticated = createServerFn({ method: "GET" })
  .validator((data: AuthenticatedGuardInput) => data)
  .handler(async ({ data }) => resolveAuthenticatedSession(data.locationHref));

export const resolveAuthenticatedGuard = createServerFn({ method: "GET" })
  .validator((data: AuthenticatedGuardInput) => data)
  .handler(async ({ data }): Promise<RouteGuardResult> => {
    const result = await resolveAuthenticatedSession(data.locationHref);
    if (result.action === "redirect") {
      return result;
    }
    return { action: "continue" };
  });
