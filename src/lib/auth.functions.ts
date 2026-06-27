import { eq } from "drizzle-orm";
import { createServerFn } from "@tanstack/react-start";
import { getRequest, getRequestHeaders } from "@tanstack/react-start/server";

import { user } from "#/db/auth-schema.ts";
import { getDb, isLocalD1Binding } from "#/db/index.ts";
import { isAllowedPostLoginRedirect } from "#/lib/auth-config.ts";
import {
  DEV_AUTH_EMAIL,
  DEV_AUTH_NAME,
  DEV_AUTH_PASSWORD,
  DEV_SIGNIN_REMOTE_D1_HINT,
  isDevSignInAllowed,
} from "#/lib/dev-auth.ts";
import { clearAuthHintCookie, setAuthHintCookie } from "#/lib/hint-cookies.server.ts";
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

/**
 * Idempotently provisions the local dev user so the one-click sign-in works on
 * a fresh database. Gated by build-time `import.meta.env.DEV`, a runtime
 * localhost check, a local D1 binding (never remote production D1), and the
 * dev-only email/password provider.
 */
export const ensureDevUser = createServerFn({ method: "POST" }).handler(async () => {
  const hostname = new URL(getRequest().url).hostname;
  const localD1 = isLocalD1Binding();

  if (!isDevSignInAllowed(import.meta.env.DEV, hostname, localD1)) {
    throw new Error(localD1 ? "Dev sign-in is not available" : DEV_SIGNIN_REMOTE_D1_HINT);
  }

  const db = getDb();
  const existing = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, DEV_AUTH_EMAIL))
    .limit(1);

  if (existing.length === 0) {
    await getAuth().api.signUpEmail({
      body: { name: DEV_AUTH_NAME, email: DEV_AUTH_EMAIL, password: DEV_AUTH_PASSWORD },
    });
  }

  return { email: DEV_AUTH_EMAIL };
});

export const getDevSignInAvailability = createServerFn({ method: "GET" }).handler(async () => {
  const hostname = new URL(getRequest().url).hostname;
  const localD1 = isLocalD1Binding();
  const available = isDevSignInAllowed(import.meta.env.DEV, hostname, localD1);

  return {
    available,
    hint: available ? undefined : DEV_SIGNIN_REMOTE_D1_HINT,
  };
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
