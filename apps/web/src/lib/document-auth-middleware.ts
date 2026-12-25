import { createMiddleware } from "@tanstack/react-start";

import {
  buildLoginPath,
  isSafeRelativePath,
  redirectWithinApp,
  resolvePostLoginPath,
} from "#/lib/auth-config.ts";
import { appendSessionCookieClear, resolveEdgeSession } from "#/lib/auth-edge.ts";
import { readRequestCookie } from "#/lib/cookies.ts";
import { isDocumentNavigation, isLoginPath, isProtectedAppPath } from "#/lib/document-request.ts";
import { parseThemeHint, THEME_HINT_COOKIE } from "#/lib/ui-hints.ts";

export const documentAuthRequestMiddleware = createMiddleware().server(
  async ({ next, request, pathname }) => {
    if (!isDocumentNavigation(request)) {
      return next();
    }

    const requestUrl = new URL(request.url);
    const { session, shouldClearSessionCookies } = await resolveEdgeSession(request);

    if (isProtectedAppPath(pathname) && !session) {
      const returnPath = `${requestUrl.pathname}${requestUrl.search}`;
      let response = redirectWithinApp(buildLoginPath(returnPath));
      if (shouldClearSessionCookies) {
        response = appendSessionCookieClear(response, request);
      }
      return response;
    }

    if (isLoginPath(pathname)) {
      const redirectParam = requestUrl.searchParams.get("redirect");

      if (redirectParam && !isSafeRelativePath(redirectParam)) {
        return redirectWithinApp("/login");
      }

      if (session) {
        return redirectWithinApp(resolvePostLoginPath(redirectParam ?? undefined));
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
