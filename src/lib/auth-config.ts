export const PRODUCTION_AUTH_URL = "https://ontology.ruud-andriessen.workers.dev";
export const LOCAL_AUTH_URL = "http://localhost:3000";

const PRODUCTION_HOSTNAME = "ontology.ruud-andriessen.workers.dev";
const PREVIEW_HOST_SUFFIX = ".ruud-andriessen.workers.dev";

export function getAuthBaseUrlFromEnv(envUrl?: string) {
  return envUrl ?? PRODUCTION_AUTH_URL;
}

export function getClientAuthBaseUrl(hostname?: string) {
  const host = hostname ?? (typeof window !== "undefined" ? window.location.hostname : undefined);

  if (host === "localhost" || host === "127.0.0.1") {
    return LOCAL_AUTH_URL;
  }

  return PRODUCTION_AUTH_URL;
}

export function isLocalHostname(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1";
}

export function isProductionHostname(hostname: string) {
  return hostname === PRODUCTION_HOSTNAME;
}

export function isPreviewHostname(hostname: string) {
  return hostname.endsWith(PREVIEW_HOST_SUFFIX) && !isProductionHostname(hostname);
}

export const CROSS_SUBDOMAIN_COOKIE_DOMAIN = "ruud-andriessen.workers.dev";

/**
 * Cross-subdomain cookies only make sense on the deployed workers.dev domain
 * (production + preview hosts share one cookie). On localhost the `Domain`
 * attribute they add is rejected by the browser, so sessions never persist —
 * gate the feature off whenever the auth base URL is not a workers.dev host.
 */
export function shouldEnableCrossSubdomainCookies(baseUrl: string) {
  try {
    const host = new URL(baseUrl).hostname;
    return isProductionHostname(host) || isPreviewHostname(host);
  } catch {
    return false;
  }
}

/** Rejects protocol-relative paths (e.g. `//evil.com`) and API paths used as browser redirects. */
export function isSafeRelativePath(path: string) {
  return path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/api/");
}

export function isAllowedPostLoginRedirect(target: string) {
  if (isSafeRelativePath(target)) {
    return true;
  }

  try {
    const url = new URL(target);
    return (
      url.origin === PRODUCTION_AUTH_URL ||
      url.origin === LOCAL_AUTH_URL ||
      isLocalHostname(url.hostname) ||
      isPreviewHostname(url.hostname)
    );
  } catch {
    return false;
  }
}

export function resolveOAuthCallbackUrl(redirectTo?: string, authBaseUrl = getClientAuthBaseUrl()) {
  if (!redirectTo) {
    return "/";
  }

  if (isSafeRelativePath(redirectTo)) {
    return redirectTo;
  }

  if (!isAllowedPostLoginRedirect(redirectTo)) {
    return "/";
  }

  try {
    const url = new URL(redirectTo, authBaseUrl);
    if (url.origin === authBaseUrl) {
      return `${url.pathname}${url.search}${url.hash}`;
    }

    // OAuth completes on the production auth origin; send users back to preview hosts.
    return redirectTo;
  } catch {
    return "/";
  }
}
