import { createApp } from "#/api/app.ts";
import { routes } from "#/api/routes.ts";
import { getConfig } from "#/config/index.ts";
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

/** Answers every request of the server. Checks where it comes from before anything else sees it. */
export async function answer(request: Request, site: Site): Promise<Response> {
  try {
    const rejection =
      redirectFromLocalhost(request, getConfig()) ??
      rejectUntrustedRequest(request, getTrustedOrigins());
    if (rejection) {
      return rejection;
    }
    setClientIp(request);
    return withPagePolicy(await respond(request, site), site.inlineScripts);
  } catch (error) {
    captureUnexpectedError(error, { source: "request" });
    throw error;
  }
}
