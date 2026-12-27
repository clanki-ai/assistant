import * as Context from "effect/Context";

import type { ReportError } from "@clanki/contracts/errors";
import type { MailProvider } from "@clanki/contracts/integrations/mail/provider";
import type { CredentialStore } from "@clanki/db/credentials";

export class MailSettings extends Context.Service<
  MailSettings,
  {
    readonly provider: MailProvider;
    readonly credentials: CredentialStore;
    readonly onError: ReportError;
  }
>()("@clanki/integrations/mail/MailSettings") {}
