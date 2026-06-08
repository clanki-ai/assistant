import { deleteCookie, getRequestHeader, setCookie } from "@tanstack/react-start/server";

const SESSION_COOKIE = "session";
const OAUTH_COOKIE = "oauth";
const ONE_DAY_SECONDS = 60 * 60 * 24;
const OAUTH_MAX_AGE_SECONDS = 600;

export function setSessionCookie(token: string) {
  setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: ONE_DAY_SECONDS,
  });
}

export function clearSessionCookie() {
  deleteCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
  });
}

export function readSessionToken() {
  const header = getRequestHeader("cookie");
  if (!header) return null;

  for (const part of header.split(/;\s*/)) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq) === SESSION_COOKIE) {
      return decodeURIComponent(part.slice(eq + 1));
    }
  }

  return null;
}

export function setOAuthCookie(value: string) {
  setCookie(OAUTH_COOKIE, value, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: OAUTH_MAX_AGE_SECONDS,
  });
}

export function readOAuthCookie() {
  const header = getRequestHeader("cookie");
  if (!header) return null;

  for (const part of header.split(/;\s*/)) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq) === OAUTH_COOKIE) {
      return decodeURIComponent(part.slice(eq + 1));
    }
  }

  return null;
}

export function clearOAuthCookie() {
  deleteCookie(OAUTH_COOKIE, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
  });
}
