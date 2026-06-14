import { createMiddleware } from "@tanstack/react-start";

import { isAllowedPostLoginRedirect } from "#/lib/auth-config.ts";
import { appendSessionCookieClear, resolveEdgeSession } from "#/lib/auth-edge.ts";
import { readRequestCookie } from "#/lib/cookies.ts";
import { isDocumentNavigation, isLoginPath, isProtectedAppPath } from "#/lib/document-request.ts";
import { parseThemeHint, THEME_HINT_COOKIE } from "#/lib/ui-hints.ts";

function buildLoginRedirect(request: Request, returnPath: string): Response {
  const loginUrl = new URL("/login", request.url);
  if (isAllowedPostLoginRedirect(returnPath)) {
    loginUrl.searchParams.set("redirect", returnPath);
  }

  return Response.redirect(loginUrl.toString(), 302);
}

function buildSignedInRedirect(request: Request, redirectParam: string | null): Response {
  const destination =
    redirectParam && isAllowedPostLoginRedirect(redirectParam) ? redirectParam : "/";

  if (destination.startsWith("/")) {
    return Response.redirect(new URL(destination, request.url).toString(), 302);
  }

  return Response.redirect(destination, 302);
}

export const documentAuthRequestMiddleware = createMiddleware().server(
  async ({ next, request, pathname }) => {
    if (!isDocumentNavigation(request)) {
      return next();
    }

    const requestUrl = new URL(request.url);
    const { session, shouldClearSessionCookies } = await resolveEdgeSession(request);

    if (isProtectedAppPath(pathname) && !session) {
      const returnPath = `${requestUrl.pathname}${requestUrl.search}`;
      let response = buildLoginRedirect(request, returnPath);
      if (shouldClearSessionCookies) {
        response = appendSessionCookieClear(response, request);
      }
      return response;
    }

    if (isLoginPath(pathname)) {
      const redirectParam = requestUrl.searchParams.get("redirect");

      if (redirectParam && !isAllowedPostLoginRedirect(redirectParam)) {
        return Response.redirect(new URL("/login", request.url).toString(), 302);
      }

      if (session) {
        return buildSignedInRedirect(request, redirectParam);
      }
    }

    const themeHint = parseThemeHint(readRequestCookie(request, THEME_HINT_COOKIE));

    return next({
      context: {
        edgeSession: session,
        themeHint,
        shouldClearSessionCookies,
      },
    });
  },
);
