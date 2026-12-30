import * as Context from "effect/Context";

import type { ReportError } from "@clanki/contracts/errors";
import type { MailProvider } from "@clanki/contracts/integrations/mail/provider";
import type { CredentialStore } from "@clanki/db/credentials";

export type IntegrationSettings = { readonly _: unique symbol };

export const IntegrationSettings = Context.Service<
  IntegrationSettings,
  {
    readonly credentials: CredentialStore;
    readonly onError: ReportError;
    /** Only for mail. */
    readonly provider: MailProvider;
  }
>("@clanki/integrations/IntegrationSettings");
