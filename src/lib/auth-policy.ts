const PUBLIC_API_PREFIX = "/api/auth";
const PROTECTED_API_PREFIX = "/api/";

/** Webhooks and other unauthenticated API entry points (must validate their own caller). */
const PUBLIC_API_PATHS = new Set(["/api/integrations/gmail/push"]);

export const PUBLIC_SERVER_FN_NAMES = new Set([
  "getSession",
  "resolveLoginGuard",
  "resolveAuthenticatedGuard",
]);

export function isPublicApiPath(pathname: string): boolean {
  return PUBLIC_API_PATHS.has(pathname);
}

export function isProtectedApiPath(pathname: string): boolean {
  return (
    pathname.startsWith(PROTECTED_API_PREFIX) &&
    !pathname.startsWith(PUBLIC_API_PREFIX) &&
    !isPublicApiPath(pathname)
  );
}
