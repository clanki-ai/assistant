/** The window shows other people's mail, so these rules must hold even when text in it runs as a script. */

import { DESKTOP_APP_ORIGIN } from "@clanki/contracts/api/desktop";

/** Others can start any installed program. */
const EXTERNAL_PROTOCOLS = new Set(["https:", "http:", "mailto:"]);
const LOCAL_PROTOCOLS = new Set(["data:", "blob:", "devtools:"]);

/** Remote images and connections would let mail report that it was read, and leak data. */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // The built server's own policy is stricter. The development server has none, and needs these.
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // The app answers the second itself, so nothing leaves this computer there.
  `connect-src 'self' ${DESKTOP_APP_ORIGIN}`,
  "object-src 'none'",
  // For the pages of apps. Every other page refuses to be in a frame.
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");

/** Without `origin`, which Node does not know of the app's own scheme, and which `blob:` also has. */
export function isAppUrl(url: string, appOrigin: string): boolean {
  const parsed = URL.parse(url);
  return parsed !== null && `${parsed.protocol}//${parsed.host}` === appOrigin;
}

export function isAllowedRequest(url: string, appOrigin: string): boolean {
  const parsed = URL.parse(url);
  return (
    parsed !== null &&
    (LOCAL_PROTOCOLS.has(parsed.protocol) ||
      isAppUrl(url, DESKTOP_APP_ORIGIN) ||
      isAppUrl(url.replace(/^ws/i, "http"), appOrigin))
  );
}

export function toExternalUrl(url: string, appOrigin: string): string | null {
  const parsed = URL.parse(url);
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
