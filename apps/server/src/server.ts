import { createApp } from "#/api/app.ts";
import { routes } from "#/api/routes.ts";
import { getConfig } from "#/config/index.ts";
import { isApiPath } from "#/lib/auth-policy.ts";
import { getTrustedOrigins } from "#/lib/auth/phone-address.ts";
import { createErrorPage, wantsPage } from "#/lib/error-page.ts";
import { redirectFromLocalhost, rejectUntrustedRequest, setClientIp } from "#/lib/request-guard.ts";
import { startRuntime } from "#/lib/runtime.ts";
import { withPagePolicy } from "#/lib/script-policy.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import type { Site } from "#/lib/site.ts";

// The development server loads all of it again after a change, so `bin/listen.ts` takes it from here.
export { printWayIn } from "#/lib/auth/address.ts";
export { stopTailscaleRetries } from "#/lib/auth/tailscale.ts";
export { startRuntime, stopRuntime } from "#/lib/runtime.ts";

const answerApi = createApp(routes);

/** Answers a request. A page that fails becomes one that people can read. */
async function respond(request: Request, site: Site): Promise<Response> {
  try {
    await startRuntime();
    return (await answerApi(request)) ?? (await site.answer(request));
  } catch (error) {
    if (!wantsPage(request)) {
      throw error;
    }
    captureUnexpectedError(error, { source: "request" });
    return createErrorPage(getConfig().logFile);
  }
}

/** Checks where a request comes from before anything else sees it. */
async function checkAndRespond(request: Request, site: Site): Promise<Response> {
  const rejection =
    redirectFromLocalhost(request, getConfig()) ??
    rejectUntrustedRequest(request, getTrustedOrigins());
  if (rejection) {
    return rejection;
  }
  setClientIp(request);
  return withPagePolicy(await respond(request, site), site.inlineScripts);
}

/** Answers every request of the server. */
export async function answer(request: Request, site: Site): Promise<Response> {
  try {
    const response = await checkAndRespond(request, site);
    if (isApiPath(new URL(request.url).pathname)) {
      // Clients may otherwise save the data of the user, with the session that they sent for it.
      response.headers.set("cache-control", "no-store");
    }
    return response;
  } catch (error) {
    captureUnexpectedError(error, { source: "request" });
    throw error;
  }
}
