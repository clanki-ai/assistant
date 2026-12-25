/**
 * What the page may load and where it may go. The window shows text from other people's mail, so
 * these rules must hold even when such text ends up running as a script. Applied in `security.ts`.
 */

/** Schemes that a browser or mail program handles. Others can start any installed program. */
const EXTERNAL_PROTOCOLS = new Set(["https:", "http:", "mailto:"]);
/** Content that is already in the page, and Electron's developer tools. */
const LOCAL_PROTOCOLS = new Set(["data:", "blob:", "devtools:"]);

/**
 * Applied on top of the server's own policy. Without remote images and connections, mail cannot
 * report that it was read, nor can text in it make the assistant's answer leak data.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // The built server's policy refuses inline scripts without its nonce, which is not known here.
  // The development server sends no policy and needs them.
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // No `worker-src`: only Sentry needs workers from `blob:`, and it cannot connect from here.
  "connect-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");

function parseUrl(url: string): URL | null {
  return URL.canParse(url) ? new URL(url) : null;
}

export function isAppUrl(url: string, appOrigin: string): boolean {
  return parseUrl(url)?.origin === appOrigin && /^https?:/i.test(url);
}

/** Whether the page may request `url`: only from the app itself, including over a WebSocket. */
export function isAllowedRequest(url: string, appOrigin: string): boolean {
  const parsed = parseUrl(url);
  return (
    parsed !== null &&
    (LOCAL_PROTOCOLS.has(parsed.protocol) || isAppUrl(url.replace(/^ws/i, "http"), appOrigin))
  );
}

/** The address to open in the user's browser, or null when the link must not leave the app. */
export function toExternalUrl(url: string, appOrigin: string): string | null {
  const parsed = parseUrl(url);
  return parsed && EXTERNAL_PROTOCOLS.has(parsed.protocol) && parsed.origin !== appOrigin
    ? parsed.href
    : null;
}

export function withContentSecurityPolicy(
  headers: Record<string, string[]> = {},
): Record<string, string[]> {
  const name =
    Object.keys(headers).find((key) => key.toLowerCase() === "content-security-policy") ??
    "Content-Security-Policy";
  return { ...headers, [name]: [...(headers[name] ?? []), CONTENT_SECURITY_POLICY] };
}
