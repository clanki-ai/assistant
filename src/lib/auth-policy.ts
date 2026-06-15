const PUBLIC_API_PREFIXES = ["/api/auth", "/api/integrations/gmail/push"] as const;
const PROTECTED_API_PREFIX = "/api/";

export const PUBLIC_SERVER_FN_NAMES = new Set([
  "getSession",
  "resolveLoginGuard",
  "resolveAuthenticatedGuard",
]);

function isPublicApiPath(pathname: string): boolean {
  return PUBLIC_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function isProtectedApiPath(pathname: string): boolean {
  return pathname.startsWith(PROTECTED_API_PREFIX) && !isPublicApiPath(pathname);
}
