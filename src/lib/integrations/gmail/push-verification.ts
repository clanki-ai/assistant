export type GmailPushVerificationConfig = {
  pubsubTopic: string;
  verificationToken: string;
};

export function verifyGmailPushTokenWithConfig(
  request: Request,
  config: GmailPushVerificationConfig,
): boolean {
  if (config.pubsubTopic.length > 0 && !config.verificationToken) {
    return false;
  }

  if (!config.verificationToken) {
    return true;
  }

  const url = new URL(request.url);
  return url.searchParams.get("token") === config.verificationToken;
}
