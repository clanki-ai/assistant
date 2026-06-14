import {
  LOCAL_AUTH_URL,
  PRODUCTION_AUTH_URL,
  isLocalHostname,
  isPreviewHostname,
} from "#/lib/auth-config.ts";

const AUTH_CORS_METHODS = "GET, POST, OPTIONS";
const AUTH_CORS_HEADERS = "Content-Type, Authorization, X-Requested-With";

export function isTrustedAuthOrigin(origin: string) {
  try {
    const url = new URL(origin);

    if (origin === LOCAL_AUTH_URL || origin === PRODUCTION_AUTH_URL) {
      return true;
    }

    return isLocalHostname(url.hostname) || isPreviewHostname(url.hostname);
  } catch {
    return false;
  }
}

function buildAuthCorsHeaders(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": AUTH_CORS_METHODS,
    "Access-Control-Allow-Headers": AUTH_CORS_HEADERS,
    Vary: "Origin",
  };
}

export function handleAuthCorsPreflight(request: Request) {
  if (request.method !== "OPTIONS") {
    return null;
  }

  const origin = request.headers.get("Origin");
  if (!origin || !isTrustedAuthOrigin(origin)) {
    return new Response(null, { status: 403 });
  }

  return new Response(null, {
    status: 204,
    headers: {
      ...buildAuthCorsHeaders(origin),
      "Access-Control-Max-Age": "86400",
    },
  });
}

export function withAuthCors(request: Request, response: Response) {
  const origin = request.headers.get("Origin");
  if (!origin || !isTrustedAuthOrigin(origin)) {
    return response;
  }

  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(buildAuthCorsHeaders(origin))) {
    headers.set(key, value);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function handleAuthRequest(request: Request) {
  const preflight = handleAuthCorsPreflight(request);
  if (preflight) {
    return preflight;
  }

  const { getAuth } = await import("#/lib/auth.ts");
  const response = await getAuth().handler(request);
  return withAuthCors(request, response);
}
