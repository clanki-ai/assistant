import { createApp } from "#/api/app.ts";
import { routes } from "#/api/routes.ts";
import { getConfig } from "#/config/index.ts";
import { saveServerAddress, showWayIn } from "#/lib/auth/address.ts";
import { isApiPath, TUNNEL_ORIGIN } from "#/lib/auth-policy.ts";
import { getTrustedOrigins } from "#/lib/auth/phone-address.ts";
import { stopTailscaleRetries as stopRetries } from "#/lib/auth/tailscale.ts";
import { createErrorPage, wantsPage } from "#/lib/error-page.ts";
import { redirectFromLocalhost, rejectUntrustedRequest, setClientIp } from "#/lib/request-guard.ts";
import { startRuntime as start } from "#/lib/runtime.ts";
import { answerAppFrame, withPagePolicy } from "#/lib/script-policy.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { runEffect } from "#/lib/services.ts";
import type { Site } from "#/lib/site.ts";

// The development server loads all of it again after a change, so `bin/listen.ts` takes it from here.
export { stopRuntime } from "#/lib/runtime.ts";
export const startRuntime = () => start(answerDevice);
/** Once it listens. */
export const printWayIn = () => {
  saveServerAddress(getConfig());
  return runEffect(showWayIn);
};
export const stopTailscaleRetries = () => runEffect(stopRetries);

const answerApi = createApp(routes);

async function respond(request: Request, site: Site, started: Promise<void>): Promise<Response> {
  try {
    await started;
    return (await answerApi(request)) ?? (await site.answer(request));
  } catch (error) {
    if (!wantsPage(request)) {
      throw error;
    }
    captureUnexpectedError(error, { source: "request" });
    return createErrorPage();
  }
}

/** Asks the services for the address of Tailscale, so only once they run. */
function loadTrustedOrigins(started: Promise<void>): Promise<string[]> {
  return started.then(
    () => runEffect(getTrustedOrigins),
    // `respond()` answers with the error.
    () => getConfig().auth.trustedOrigins,
  );
}

/** Checks where a request comes from before anything else sees it. `device` is that of a tunnel. */
async function checkAndRespond(
  request: Request & { ip?: string },
  site: Site,
  device: string | null,
): Promise<Response> {
  const redirect = redirectFromLocalhost(request, getConfig());
  if (redirect) {
    return redirect;
  }
  const started = startRuntime();
  const trustedOrigins = device ? [TUNNEL_ORIGIN] : await loadTrustedOrigins(started);
  const rejection = rejectUntrustedRequest(request, trustedOrigins);
  if (rejection) {
    return rejection;
  }
  const frame = answerAppFrame(request);
  if (frame) {
    return frame;
  }
  setClientIp(request, device ?? request.ip);
  return withPagePolicy(await respond(request, site, started), site.inlineScripts);
}

export async function answer(
  request: Request,
  site: Site,
  device: string | null = null,
): Promise<Response> {
  try {
    const response = await checkAndRespond(request, site, device);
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

/** The apps bring their own pages, and the source that the development server sends is not for them. */
const noSite: Site = {
  answer: () => Promise.resolve(new Response("Not found", { status: 404 })),
  inlineScripts: [],
};

/** For requests through Connect, which have the bearer token of an app and never a cookie. */
export function answerDevice(request: Request, device: string): Promise<Response> {
  request.headers.delete("cookie");
  return answer(request, noSite, device);
}
