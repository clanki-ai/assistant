export type GmailPushNotification = {
  emailAddress: string;
  historyId: string;
};

export type PubSubPushBody = {
  message?: {
    data?: string;
    messageId?: string;
    publishTime?: string;
  };
  subscription?: string;
};

export function decodeGmailPushNotification(body: PubSubPushBody): GmailPushNotification | null {
  const encoded = body.message?.data;
  if (!encoded) {
    return null;
  }

  try {
    const decoded = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    const payload = JSON.parse(decoded) as {
      emailAddress?: string;
      historyId?: string | number;
    };

    if (!payload.emailAddress || payload.historyId === undefined) {
      return null;
    }

    return {
      emailAddress: payload.emailAddress.trim().toLowerCase(),
      historyId: String(payload.historyId),
    };
  } catch {
    return null;
  }
}
