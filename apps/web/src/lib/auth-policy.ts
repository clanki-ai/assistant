/** Webhooks that verify their own token instead of a session. Other services call them. */
const WEBHOOK_API_PATHS = new Set(["/api/integrations/gmail/push"]);
/** What the login page shows depends on this. It only tells whether an account and Google exist. */
const SIGN_IN_OPTIONS_API_PATH = "/api/sign-in-options";
/** Opens, shows and ends sessions, so it checks them itself. */
const SESSION_API_PATH = "/api/session";
/** Handled entirely by Better Auth, which checks sessions itself. */
const AUTH_API_PREFIX = "/api/auth/";

function decodeFully(path: string): string {
  let current = path;
  try {
    for (
      let next = decodeURIComponent(current);
      next !== current;
      next = decodeURIComponent(next)
    ) {
      current = next;
    }
  } catch {
    // Not valid percent-encoding, so there is nothing further to decode.
  }
  return current;
}

/** The router ignores case and surplus slashes and decodes the path, so every such variant counts. */
export function isApiPath(pathname: string): boolean {
  const path = decodeFully(pathname)
    .replaceAll(/[/\\]+/g, "/")
    .toLowerCase();
  return path === "/api" || path.startsWith("/api/");
}

/** Null for spellings that are not plainly one path, which are therefore never public. */
function toPlainPath(pathname: string): string | null {
  return /[%\\]|\/\//.test(pathname) ? null : pathname.toLowerCase().replace(/\/$/, "");
}

export function isWebhookPath(pathname: string): boolean {
  const path = toPlainPath(pathname);
  return path !== null && WEBHOOK_API_PATHS.has(path);
}

/** Every API path needs a session unless it is listed above. */
export function isProtectedApiPath(pathname: string): boolean {
  const path = toPlainPath(pathname);
  const isPublic =
    isWebhookPath(pathname) ||
    path === SIGN_IN_OPTIONS_API_PATH ||
    path === SESSION_API_PATH ||
    path?.startsWith(AUTH_API_PREFIX) === true;
  return isApiPath(pathname) && !isPublic;
}
