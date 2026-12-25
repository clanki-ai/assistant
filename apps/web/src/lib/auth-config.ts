const PLACEHOLDER_ORIGIN = "http://localhost";

/**
 * Accepts only pages of this app as a redirect target. Parsing the path the way a
 * browser does also catches disguised hosts such as `//evil.com` or `/\evil.com`.
 */
export function isSafeRelativePath(path: string): boolean {
  if (!path.startsWith("/")) {
    return false;
  }

  try {
    const url = new URL(path, PLACEHOLDER_ORIGIN);
    return url.origin === PLACEHOLDER_ORIGIN && !/^\/(?:api)?\//.test(url.pathname);
  } catch {
    return false;
  }
}

export function resolvePostLoginPath(redirectTo?: string): string {
  return redirectTo && isSafeRelativePath(redirectTo) ? redirectTo : "/";
}

/** The login page, which returns to `returnPath` after signing in. */
export function buildLoginPath(returnPath: string): string {
  return isSafeRelativePath(returnPath)
    ? `/login?${new URLSearchParams({ redirect: returnPath })}`
    : "/login";
}

/**
 * Redirects within the app by path only. Behind a proxy that ends HTTPS, such as
 * portless, the server does not know the scheme that the browser used.
 */
export function redirectWithinApp(path: string): Response {
  const { pathname, search, hash } = new URL(path, PLACEHOLDER_ORIGIN);
  return new Response(null, { status: 302, headers: { location: pathname + search + hash } });
}
