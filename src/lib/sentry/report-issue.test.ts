import { describe, expect, it } from "vitest";

import { enrichReportIssueFeedback } from "#/lib/sentry/report-issue.ts";

describe("enrichReportIssueFeedback", () => {
  it("attaches report context and source without creating a linked error event", () => {
    const feedbackEvent: {
      contexts: {
        feedback?: Record<string, unknown>;
        report?: Record<string, unknown>;
      };
    } = {
      contexts: {
        feedback: {
          message: "Something broke",
        },
      },
    };

    enrichReportIssueFeedback(feedbackEvent, {
      url: "https://example.com/chat",
      path: "/chat",
      userAgent: "TestBrowser/1.0",
    });

    expect(feedbackEvent.contexts.feedback).toEqual({
      message: "Something broke",
      source: "report-issue",
    });
    expect(feedbackEvent.contexts.report).toEqual({
      url: "https://example.com/chat",
      path: "/chat",
      userAgent: "TestBrowser/1.0",
    });
  });
});
