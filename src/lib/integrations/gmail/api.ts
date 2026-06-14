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

export type GmailProfile = {
  emailAddress: string;
  messagesTotal: number;
  threadsTotal: number;
  historyId: string;
};

export type GmailHistoryRecord = {
  id: string;
  messages?: Array<{ id: string; threadId: string }>;
  messagesAdded?: Array<{ message: { id: string; threadId: string } }>;
  messagesDeleted?: Array<{ message: { id: string; threadId: string } }>;
};

export type GmailHistoryListResponse = {
  history?: GmailHistoryRecord[];
  historyId?: string;
  nextPageToken?: string;
};

export type GmailSyncConfig = {
  maxMessages?: number;
  query?: string;
};

export type GmailHistoryChanges = {
  addedMessageIds: string[];
  deletedMessageIds: string[];
  latestHistoryId: string;
};

export type GmailWatchResponse = {
  historyId: string;
  expiration: string;
};

export class GmailHistoryExpiredError extends Error {
  constructor() {
    super("Gmail history cursor expired");
    this.name = "GmailHistoryExpiredError";
  }
}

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

export function collectGmailHistoryChanges(
  records: GmailHistoryRecord[],
): Pick<GmailHistoryChanges, "addedMessageIds" | "deletedMessageIds"> {
  const added = new Set<string>();
  const deleted = new Set<string>();

  for (const record of records) {
    for (const entry of record.messagesDeleted ?? []) {
      if (!added.has(entry.message.id)) {
        deleted.add(entry.message.id);
      }
      added.delete(entry.message.id);
    }

    for (const entry of record.messagesAdded ?? []) {
      added.add(entry.message.id);
      deleted.delete(entry.message.id);
    }
  }

  return {
    addedMessageIds: [...added],
    deletedMessageIds: [...deleted],
  };
}

async function gmailFetch<T>(accessToken: string, path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);

  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me${path}`, {
    ...init,
    headers,
  });

  if (!response.ok) {
    throw new Error(`Gmail request failed with status ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export async function getGmailProfile(accessToken: string): Promise<GmailProfile> {
  return gmailFetch<GmailProfile>(accessToken, "/profile");
}

export async function getGmailMessage(
  accessToken: string,
  messageId: string,
): Promise<GmailMessage | null> {
  const response = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`Gmail message fetch failed with status ${response.status}`);
  }

  return response.json() as Promise<GmailMessage>;
}

export async function listGmailHistoryChanges(
  accessToken: string,
  startHistoryId: string,
): Promise<GmailHistoryChanges> {
  const added = new Set<string>();
  const deleted = new Set<string>();
  let pageToken: string | undefined;
  let latestHistoryId = startHistoryId;

  do {
    const params = new URLSearchParams({
      startHistoryId,
      historyTypes: "messageAdded",
    });
    params.append("historyTypes", "messageDeleted");
    if (pageToken) {
      params.set("pageToken", pageToken);
    }

    const response = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/history?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    if (response.status === 404) {
      throw new GmailHistoryExpiredError();
    }

    if (!response.ok) {
      throw new Error(`Gmail history failed with status ${response.status}`);
    }

    const payload: GmailHistoryListResponse = await response.json();
    if (payload.historyId) {
      latestHistoryId = payload.historyId;
    }

    const changes = collectGmailHistoryChanges(payload.history ?? []);
    for (const messageId of changes.deletedMessageIds) {
      if (!added.has(messageId)) {
        deleted.add(messageId);
      }
      added.delete(messageId);
    }
    for (const messageId of changes.addedMessageIds) {
      added.add(messageId);
      deleted.delete(messageId);
    }

    pageToken = payload.nextPageToken;
  } while (pageToken);

  return {
    addedMessageIds: [...added],
    deletedMessageIds: [...deleted],
    latestHistoryId,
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

      const message = await getGmailMessage(accessToken, messageRef.id);
      if (message) {
        collected.push(message);
      }
    }

    pageToken = listPayload.nextPageToken;
    if (!pageToken) {
      break;
    }
  }

  return collected;
}

export async function watchGmailMailbox(
  accessToken: string,
  topicName: string,
): Promise<GmailWatchResponse> {
  return gmailFetch<GmailWatchResponse>(accessToken, "/watch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topicName }),
  });
}

export async function stopGmailMailboxWatch(accessToken: string): Promise<void> {
  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/stop", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok && response.status !== 404) {
    throw new Error(`Gmail stop watch failed with status ${response.status}`);
  }
}
