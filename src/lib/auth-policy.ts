const PUBLIC_API_PREFIX = "/api/auth";
const PROTECTED_API_PREFIX = "/api/";

export const PUBLIC_SERVER_FN_NAMES = new Set([
  "getSession",
  "resolveLoginGuard",
  "resolveAuthenticatedGuard",
  "ensureAuthenticated",
]);

export function isProtectedApiPath(pathname: string): boolean {
  return pathname.startsWith(PROTECTED_API_PREFIX) && !pathname.startsWith(PUBLIC_API_PREFIX);
}
