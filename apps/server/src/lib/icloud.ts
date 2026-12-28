import * as Layer from "effect/Layer";

import { credentials } from "#/lib/credentials.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { IcloudSettings } from "@clanki/integrations/icloud/settings";

export const icloudSettings = Layer.succeed(IcloudSettings, {
  credentials,
  onError: captureUnexpectedError,
});
