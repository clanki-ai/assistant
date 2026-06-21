export function parseWebhookResponseBody(bodyText: string): unknown {
  if (bodyText.length === 0) {
    return null;
  }

  try {
    return JSON.parse(bodyText);
  } catch {
    return bodyText;
  }
}
