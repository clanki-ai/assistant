import type { ReportError } from "#/lib/errors.ts";

/** What the integrations need from the server that runs them. */
export type IntegrationSettings = {
  /** Null when Google sign-in is not set up. */
  google: { clientId: string; clientSecret: string } | null;
  gmailPush: { pubsubTopic: string | undefined; verificationToken: string | undefined };
  onError: ReportError;
};
