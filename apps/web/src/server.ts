import handler from "@tanstack/react-start/server-entry";

import { getConfig } from "#/config/index.ts";
import { rejectUntrustedRequest, setClientIp } from "#/lib/request-guard.ts";
import { startRuntime } from "#/lib/runtime.ts";
import { setScriptNonce, withScriptPolicy } from "#/lib/script-policy.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

// Used by `bin/start.mjs` and the dev server plugin in `vite.config.ts`.
export { getConfig } from "#/config/index.ts";
export { startRuntime, stopRuntime } from "#/lib/runtime.ts";

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      const rejection = rejectUntrustedRequest(request, getConfig().auth.trustedOrigins);
      if (rejection) {
        return rejection;
      }
      setClientIp(request);

      await startRuntime();
      const nonce = setScriptNonce(request);
      const response = await handler.fetch(request);
      // Vite adds inline scripts of its own in development.
      return import.meta.env.DEV ? response : withScriptPolicy(response, nonce);
    } catch (error) {
      captureUnexpectedError(error, { source: "request" });
      throw error;
    }
  },
};
