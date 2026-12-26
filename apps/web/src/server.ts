import { createStartHandler, defaultStreamHandler } from "@tanstack/react-start/server";

import { createApp } from "@clanki/server/app";
import { routes } from "@clanki/server/routes";
import { getConfig } from "@clanki/server/config";
import { createErrorPage, wantsPage } from "@clanki/server/error-page";
import { getTrustedOrigins } from "@clanki/server/phone-address";
import {
  redirectFromLocalhost,
  rejectUntrustedRequest,
  setClientIp,
} from "@clanki/server/request-guard";
import { startRuntime } from "@clanki/server/runtime";
import { setScriptNonce, withPagePolicy } from "@clanki/server/script-policy";
import { captureUnexpectedError } from "@clanki/server/capture";

// Used by `bin/start.mjs` and the dev server plugin in `vite.config.ts`.
export { getConfig } from "@clanki/server/config";
export { printWayIn } from "@clanki/server/address";
export { claimLoopback, createDrain } from "@clanki/server/http-server";
export { startRuntime, stopRuntime } from "@clanki/server/runtime";

const answerApi = createApp(routes);

const handlePage = createStartHandler((context) => {
  // The router keeps these to itself.
  for (const match of context.router.state.matches) {
    if (match.status === "error") {
      captureUnexpectedError(match.error, { source: "page", route: match.routeId });
    }
  }
  return defaultStreamHandler(context);
});

/** Answers a request. A page that fails becomes one that people can read. */
async function respond(request: Request): Promise<Response> {
  const isPage = wantsPage(request);
  try {
    await startRuntime();
    const response = (await answerApi(request)) ?? (await handlePage(request));
    return isPage && response.status >= 500 ? createErrorPage(getConfig().logFile) : response;
  } catch (error) {
    if (!isPage) {
      throw error;
    }
    captureUnexpectedError(error, { source: "request" });
    return createErrorPage(getConfig().logFile);
  }
}

const server = {
  async fetch(request: Request): Promise<Response> {
    try {
      const config = getConfig();
      const rejection =
        redirectFromLocalhost(request, config) ??
        rejectUntrustedRequest(request, getTrustedOrigins());
      if (rejection) {
        return rejection;
      }
      setClientIp(request);

      const nonce = setScriptNonce(request);
      const response = await respond(request);
      // Vite adds inline scripts of its own in development.
      return withPagePolicy(response, import.meta.env.DEV ? null : nonce);
    } catch (error) {
      captureUnexpectedError(error, { source: "request" });
      throw error;
    }
  },
};

export default server;
