import { defineRoute } from "#/api/route.ts";
import { tailscaleApi } from "@clanki/contracts/api/endpoints";

import { runDesktopApiHandler } from "#/lib/api/authenticated.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { runTailscale } from "#/lib/auth/tailscale.ts";

const MAX_BODY_BYTES = 1_024;

export const tailscaleRoute = defineRoute(tailscaleApi, {
  GET: ({ request }) =>
    runDesktopApiHandler(request, async () => apiSuccess(await runTailscale("check"))),
  PUT: ({ request, readBody }) =>
    runDesktopApiHandler(request, async () => {
      const { isOn } = await readBody(MAX_BODY_BYTES);
      return apiSuccess(await runTailscale(isOn ? "on" : "off"));
    }),
});
