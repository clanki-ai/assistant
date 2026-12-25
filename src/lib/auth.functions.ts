import { createServerFn } from "@tanstack/react-start";
import { getRequest, getRequestHeaders } from "@tanstack/react-start/server";

import { getConfig } from "#/config/index.ts";
import { getDb } from "#/db/index.ts";
import { isSafeRelativePath } from "#/lib/auth-config.ts";
import { getAuth, hasAccount } from "#/lib/auth.ts";
import { clearAuthHintCookie, setAuthHintCookie } from "#/lib/hint-cookies.server.ts";

type LoginGuardInput = {
  redirect?: string;
};

type RouteGuardResult =
  | { action: "continue" }
  | { action: "redirect"; href: string }
  | { action: "redirect"; to: "/" };

export const getSession = createServerFn({ method: "GET" }).handler(async () => {
  const headers = getRequestHeaders();
  const session = await getAuth().api.getSession({ headers });

  if (session?.user) {
    setAuthHintCookie({
      name: session.user.name,
      email: session.user.email,
      image: session.user.image ?? undefined,
    });
  } else {
    clearAuthHintCookie();
  }

  return session;
});

/** What the login page may offer. Readable without a session. */
export const getSignInOptions = createServerFn({ method: "GET" }).handler(async () => ({
  canCreateAccount: !(await hasAccount(getDb())),
  google: getConfig().google !== null,
}));

export const resolveLoginGuard = createServerFn({ method: "GET" })
  .validator((data: LoginGuardInput) => data)
  .handler(async ({ data }): Promise<RouteGuardResult> => {
    const session = await getAuth().api.getSession({ headers: getRequestHeaders() });

    if (session) {
      if (data.redirect && isSafeRelativePath(data.redirect)) {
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
    const session = await getAuth().api.getSession({ headers: getRequestHeaders() });

    if (!session) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("redirect", data.locationHref);
      return { action: "redirect", href: loginUrl.toString() };
    }

    return { action: "continue" };
  });
