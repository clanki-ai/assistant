import { describe, expect, it } from "vitest";

import { appErrorFromGmailApiResponse } from "./api-error.ts";

describe("appErrorFromGmailApiResponse", () => {
  it("maps invalid watch topic configuration to gmail_not_configured", () => {
    const error = appErrorFromGmailApiResponse(400, "/watch", {
      error: {
        message: "Invalid topicName does not match projects/example/topics/gmail-push",
        errors: [{ reason: "invalidArgument" }],
      },
    });

    expect(error.code).toBe("gmail_not_configured");
    expect(error.status).toBe(500);
  });

  it("maps Gmail auth failures to gmail_not_authorized", () => {
    const error = appErrorFromGmailApiResponse(401, "/profile", {
      error: {
        message: "Request had invalid authentication credentials.",
        errors: [{ reason: "authError" }],
      },
    });

    expect(error.code).toBe("gmail_not_authorized");
    expect(error.status).toBe(409);
  });

  it("maps other 4xx responses to gmail_api_error", () => {
    const error = appErrorFromGmailApiResponse(400, "/profile", {
      error: {
        message: "Bad request",
      },
    });

    expect(error.code).toBe("gmail_api_error");
    expect(error.status).toBe(400);
    expect(error.message).toBe("Bad request");
  });

  it("maps Gmail outages to gmail_api_unavailable", () => {
    const error = appErrorFromGmailApiResponse(503, "/profile", {
      error: {
        message: "Backend unavailable",
      },
    });

    expect(error.code).toBe("gmail_api_unavailable");
    expect(error.status).toBe(503);
  });
});
