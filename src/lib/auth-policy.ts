const PUBLIC_API_PREFIX = "/api/auth";
const PROTECTED_API_PREFIX = "/api/";

/** Webhook endpoints authenticated by their own verification (not session cookies). */
const PUBLIC_API_PATHS = new Set(["/api/integrations/gmail/push"]);

export const PUBLIC_SERVER_FN_NAMES = new Set([
  "getSession",
  "resolveLoginGuard",
  "resolveAuthenticatedGuard",
  // Dev-only; handlers are stripped from production builds.
  "ensureDevUser",
  "getDevSignInAvailability",
]);

export function isProtectedApiPath(pathname: string): boolean {
  if (PUBLIC_API_PATHS.has(pathname)) {
    return false;
  }

  return pathname.startsWith(PROTECTED_API_PREFIX) && !pathname.startsWith(PUBLIC_API_PREFIX);
}
