import * as Layer from "effect/Layer";

import { mcpSignInCallbackApi } from "@clanki/contracts/api/endpoints";
import { McpSettings } from "@clanki/mcp/settings";
import { getConfig } from "#/config/index.ts";
import { credentials } from "#/lib/credentials.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

export const mcpSettings = Layer.succeed(McpSettings, {
  credentials,
  // Not the public address, which can be that of a proxy that this browser does not reach.
  getRedirectUrl: () => `http://127.0.0.1:${getConfig().port}${mcpSignInCallbackApi.path}`,
  onError: captureUnexpectedError,
});
