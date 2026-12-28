import * as Context from "effect/Context";

import type { CredentialSettings } from "../credentials.ts";

export class IcloudSettings extends Context.Service<IcloudSettings, CredentialSettings>()(
  "@clanki/integrations/icloud/IcloudSettings",
) {}
