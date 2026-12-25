import { getCookies, getSessionCookie } from "better-auth/cookies";

import { getAuth } from "#/lib/auth.ts";

export type EdgeSessionResult = {
  session: Awaited<ReturnType<ReturnType<typeof getAuth>["api"]["getSession"]>>;
  shouldClearSessionCookies: boolean;
};

export async function resolveEdgeSession(request: Request): Promise<EdgeSessionResult> {
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    const hasSessionCookie = Boolean(getSessionCookie(request));

    return {
      session,
      shouldClearSessionCookies: !session && hasSessionCookie,
    };
  } catch {
    return {
      session: null,
      shouldClearSessionCookies: Boolean(getSessionCookie(request)),
    };
  }
}

function formatExpiredCookie(
  name: string,
  attributes: {
    path?: string;
    domain?: string;
    secure?: boolean;
    sameSite?: string;
  },
): string {
  const parts = [`${name}=`, `Path=${attributes.path ?? "/"}`, "Max-Age=0"];
  if (attributes.domain) {
    parts.push(`Domain=${attributes.domain}`);
  }
  if (attributes.secure) {
    parts.push("Secure");
  }
  if (attributes.sameSite) {
    const sameSite =
      typeof attributes.sameSite === "string"
        ? attributes.sameSite.charAt(0).toUpperCase() + attributes.sameSite.slice(1).toLowerCase()
        : "Lax";
    parts.push(`SameSite=${sameSite}`);
  }
  return parts.join("; ");
}

export function appendSessionCookieClear(response: Response, request: Request): Response {
  const authCookies = getCookies(getAuth().options);
  const hostname = new URL(request.url).hostname;
  const isLocal = hostname === "localhost" || hostname === "127.0.0.1";
  const headers = new Headers(response.headers);

  for (const cookie of Object.values(authCookies)) {
    const cookieNames = new Set<string>([cookie.name]);
    if (cookie.name.startsWith("__Secure-")) {
      cookieNames.add(cookie.name.slice("__Secure-".length));
    } else {
      cookieNames.add(`__Secure-${cookie.name}`);
    }

    for (const name of cookieNames) {
      const attributes = { ...cookie.attributes };
      if (isLocal) {
        delete attributes.domain;
        attributes.secure = name.startsWith("__Secure-");
      }

      headers.append("Set-Cookie", formatExpiredCookie(name, attributes));
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
