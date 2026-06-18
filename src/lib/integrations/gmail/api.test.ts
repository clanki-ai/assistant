import { afterEach, describe, expect, it, vi } from "vitest";

import {
  collectGmailHistoryChanges,
  listGmailHistoryChanges,
  mapGmailMessageToEmailRow,
  parseSenderEmail,
} from "./api.ts";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("parseSenderEmail", () => {
  it("parses email addresses from From headers", () => {
    expect(parseSenderEmail("Alice <alice@example.com>")).toBe("alice@example.com");
    expect(parseSenderEmail("bob@example.com")).toBe("bob@example.com");
  });
});

describe("collectGmailHistoryChanges", () => {
  it("deduplicates added and deleted message ids across history records", () => {
    const changes = collectGmailHistoryChanges([
      {
        id: "1",
        messagesAdded: [{ message: { id: "a", threadId: "t1" } }],
      },
      {
        id: "2",
        messagesAdded: [{ message: { id: "b", threadId: "t2" } }],
        messagesDeleted: [{ message: { id: "c", threadId: "t3" } }],
      },
      {
        id: "3",
        messagesAdded: [{ message: { id: "c", threadId: "t3" } }],
      },
    ]);

    expect(changes.addedMessageIds).toEqual(["a", "b", "c"]);
    expect(changes.deletedMessageIds).toEqual([]);
  });

  it("prefers additions over deletions for the same message id", () => {
    const changes = collectGmailHistoryChanges([
      {
        id: "1",
        messagesDeleted: [{ message: { id: "a", threadId: "t1" } }],
        messagesAdded: [{ message: { id: "a", threadId: "t1" } }],
      },
    ]);

    expect(changes.addedMessageIds).toEqual(["a"]);
    expect(changes.deletedMessageIds).toEqual([]);
  });

  it("treats label-added history entries as message additions", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const requestUrl =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const url = new URL(requestUrl);

      expect(url.searchParams.getAll("historyTypes")).toEqual([
        "messageAdded",
        "messageDeleted",
        "labelAdded",
      ]);

      return new Response(
        JSON.stringify({
          historyId: "11",
          history: [
            {
              id: "10",
              labelsAdded: [
                {
                  message: { id: "a", threadId: "t1" },
                  labelIds: ["INBOX"],
                },
              ],
            },
          ],
        }),
        { status: 200 },
      );
    });
    globalThis.fetch = fetchMock as typeof fetch;

    const changes = await listGmailHistoryChanges("token", "10");

    expect(changes.addedMessageIds).toEqual(["a"]);
    expect(changes.deletedMessageIds).toEqual([]);
    expect(changes.latestHistoryId).toBe("11");
  });
});

describe("mapGmailMessageToEmailRow", () => {
  it("maps gmail metadata into ontology email values", () => {
    const mapped = mapGmailMessageToEmailRow({
      id: "msg-1",
      threadId: "thread-1",
      snippet: "Hello",
      internalDate: "1710000000000",
      payload: {
        mimeType: "text/plain",
        headers: [
          { name: "Subject", value: "Test" },
          { name: "From", value: "Ada <ada@example.com>" },
        ],
        body: { data: btoa("Full email body") },
      },
    });

    expect(mapped.externalId).toBe("msg-1");
    expect(mapped.values.subject).toBe("Test");
    expect(mapped.values.sender_email).toBe("ada@example.com");
    expect(mapped.values.snippet).toBe("Hello");
    expect(mapped.values.body_text).toBe("Full email body");
    expect(mapped.values.body_html).toBeNull();
    expect(mapped.values.received_at).toBe(1710000000000);
  });
});
