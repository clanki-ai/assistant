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
