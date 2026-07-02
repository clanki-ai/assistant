const DOCUMENT_FETCH_DEST = "document";

export function isDocumentNavigation(request: Request): boolean {
  const fetchDest = request.headers.get("sec-fetch-dest");
  if (fetchDest) {
    return fetchDest === DOCUMENT_FETCH_DEST;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return false;
  }

  const accept = request.headers.get("accept") ?? "";
  return accept.includes("text/html");
}

export function isApiPath(pathname: string): boolean {
  return pathname.startsWith("/api/");
}

export function isLoginPath(pathname: string): boolean {
  return pathname === "/login";
}

/** App pages that require a verified session before HTML is served. */
export function isProtectedAppPath(pathname: string): boolean {
  if (isApiPath(pathname) || isLoginPath(pathname)) {
    return false;
  }

  return (
    pathname === "/" ||
    pathname === "/entities" ||
    pathname.startsWith("/entities/") ||
    pathname === "/integrations" ||
    pathname.startsWith("/integrations/") ||
    pathname === "/automations" ||
    pathname.startsWith("/automations/")
  );
}
