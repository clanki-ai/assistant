export type GmailMessageHeader = {
  name: string;
  value: string;
};

export type GmailMessage = {
  id: string;
  threadId: string;
  snippet?: string;
  internalDate?: string;
  payload?: {
    headers?: GmailMessageHeader[];
  };
};

export type GmailListResponse = {
  messages?: Array<{ id: string; threadId: string }>;
  nextPageToken?: string;
  resultSizeEstimate?: number;
};

export type GmailSyncConfig = {
  maxMessages?: number;
  query?: string;
};

function getHeader(message: GmailMessage, name: string): string | undefined {
  const header = message.payload?.headers?.find(
    (entry) => entry.name.toLowerCase() === name.toLowerCase(),
  );
  return header?.value;
}

export function parseSenderEmail(fromHeader: string | undefined): string | null {
  if (!fromHeader) {
    return null;
  }

  const bracketMatch = fromHeader.match(/<([^>]+)>/);
  if (bracketMatch?.[1]) {
    return bracketMatch[1].trim().toLowerCase();
  }

  const emailMatch = fromHeader.match(/[^\s<>]+@[^\s<>]+/);
  return emailMatch?.[0]?.trim().toLowerCase() ?? null;
}

export function mapGmailMessageToEmailRow(message: GmailMessage) {
  const senderEmail = parseSenderEmail(getHeader(message, "From"));

  return {
    externalId: message.id,
    values: {
      subject: getHeader(message, "Subject") ?? "(no subject)",
      sender_email: senderEmail ?? "unknown@invalid",
      snippet: message.snippet ?? null,
      received_at: message.internalDate ? Number.parseInt(message.internalDate, 10) : Date.now(),
    },
    senderEmail,
  };
}

export async function listGmailMessages(
  accessToken: string,
  config: GmailSyncConfig = {},
): Promise<GmailMessage[]> {
  const maxMessages = config.maxMessages ?? 50;
  const collected: GmailMessage[] = [];
  let pageToken: string | undefined;

  while (collected.length < maxMessages) {
    const params = new URLSearchParams({ maxResults: String(Math.min(maxMessages, 100)) });
    if (config.query) {
      params.set("q", config.query);
    }
    if (pageToken) {
      params.set("pageToken", pageToken);
    }

    const listResponse = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    if (!listResponse.ok) {
      throw new Error(`Gmail list failed with status ${listResponse.status}`);
    }

    const listPayload: GmailListResponse = await listResponse.json();
    const messageRefs = listPayload.messages ?? [];
    if (messageRefs.length === 0) {
      break;
    }

    for (const messageRef of messageRefs) {
      if (collected.length >= maxMessages) {
        break;
      }

      const detailResponse = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageRef.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );

      if (!detailResponse.ok) {
        continue;
      }

      const message: GmailMessage = await detailResponse.json();
      collected.push(message);
    }

    pageToken = listPayload.nextPageToken;
    if (!pageToken) {
      break;
    }
  }

  return collected;
}
