export type GmailMessagePart = {
  mimeType?: string;
  body?: {
    data?: string;
    size?: number;
  };
  parts?: GmailMessagePart[];
};

export function decodeGmailBase64Url(data: string): string {
  const base64 = data.replace(/-/g, "+").replace(/_/g, "/");
  const padLength = (4 - (base64.length % 4)) % 4;
  const padded = base64 + "=".repeat(padLength);

  if (typeof Buffer !== "undefined") {
    return Buffer.from(padded, "base64").toString("utf-8");
  }

  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function extractGmailMessageBodies(payload: GmailMessagePart | undefined): {
  bodyText: string | null;
  bodyHtml: string | null;
} {
  let bodyText: string | null = null;
  let bodyHtml: string | null = null;

  function visit(part: GmailMessagePart) {
    const mimeType = part.mimeType?.toLowerCase() ?? "";
    const data = part.body?.data;

    if (data && (mimeType === "text/plain" || mimeType === "text/html")) {
      const decoded = decodeGmailBase64Url(data);
      if (mimeType === "text/plain") {
        if (!bodyText || decoded.length > bodyText.length) {
          bodyText = decoded;
        }
      } else if (!bodyHtml || decoded.length > bodyHtml.length) {
        bodyHtml = decoded;
      }
    }

    for (const child of part.parts ?? []) {
      visit(child);
    }
  }

  if (payload) {
    visit(payload);
  }

  return { bodyText, bodyHtml };
}
