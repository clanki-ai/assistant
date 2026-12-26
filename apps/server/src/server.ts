import { createApp } from "#/api/app.ts";
import { routes } from "#/api/routes.ts";
import { getConfig } from "#/config/index.ts";
import { showWayIn } from "#/lib/auth/address.ts";
import { isApiPath } from "#/lib/auth-policy.ts";
import { getTrustedOrigins } from "#/lib/auth/phone-address.ts";
import { stopTailscaleRetries as stopRetries } from "#/lib/auth/tailscale.ts";
import { createErrorPage, wantsPage } from "#/lib/error-page.ts";
import { redirectFromLocalhost, rejectUntrustedRequest, setClientIp } from "#/lib/request-guard.ts";
import { startRuntime } from "#/lib/runtime.ts";
import { withPagePolicy } from "#/lib/script-policy.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { runEffect } from "#/lib/services.ts";
import type { Site } from "#/lib/site.ts";

// The development server loads all of it again after a change, so `bin/listen.ts` takes it from here.
export { startRuntime, stopRuntime } from "#/lib/runtime.ts";
export const printWayIn = () => runEffect(showWayIn);
export const stopTailscaleRetries = () => runEffect(stopRetries);

const answerApi = createApp(routes);

/** Answers a request. A page that fails becomes one that people can read. */
async function respond(request: Request, site: Site, start: Promise<void>): Promise<Response> {
  try {
    await start;
    return (await answerApi(request)) ?? (await site.answer(request));
  } catch (error) {
    if (!wantsPage(request)) {
      throw error;
    }
    captureUnexpectedError(error, { source: "request" });
    return createErrorPage(getConfig().logFile);
  }
}

/**
 * The addresses for phones are in the database, so they are only trusted once that is open. In
 * production it is before the first request, and in development new code starts with one.
 */
function loadTrustedOrigins(start: Promise<void>): Promise<string[]> {
  return start.then(
    () => runEffect(getTrustedOrigins),
    // `respond()` answers with the error.
    () => getConfig().auth.trustedOrigins,
  );
}

/** Checks where a request comes from before anything else sees it. */
async function checkAndRespond(request: Request, site: Site): Promise<Response> {
  const redirect = redirectFromLocalhost(request, getConfig());
  if (redirect) {
    return redirect;
  }
  const start = startRuntime();
  const rejection = rejectUntrustedRequest(request, await loadTrustedOrigins(start));
  if (rejection) {
    return rejection;
  }
  setClientIp(request);
  return withPagePolicy(await respond(request, site, start), site.inlineScripts);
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
