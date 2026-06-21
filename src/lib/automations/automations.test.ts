import { describe, expect, it } from "vitest";

import { parseWebhookResponseBody } from "./response-body.ts";
import { evaluateStepCondition } from "./conditions.ts";
import { matchesFilter } from "./filters.ts";
import { parseAgentOutput } from "./output-schema.ts";
import { resolveRowValues } from "./templates.ts";
import { automationStepSchema, type OntologyEvent, type RunContext } from "./types.ts";
import { validateAutomationDefinition } from "./validation.ts";

const sampleEvent: OntologyEvent = {
  id: "evt-1",
  type: "row.created",
  entity: "email",
  rowId: 1,
  row: {
    subject: "Parcel update",
    sender_email: "courier@example.com",
    body_text: "Tracking 1Z999",
  },
  source: { type: "integration", userId: "user-1", integrationId: 2 },
  occurredAt: new Date().toISOString(),
};

describe("matchesFilter", () => {
  it("matches when all clauses pass", () => {
    expect(
      matchesFilter(
        {
          all: [{ field: "sender_email", op: "ends_with", value: "@example.com" }],
        },
        sampleEvent,
      ),
    ).toBe(true);
  });

  it("rejects when a clause fails", () => {
    expect(
      matchesFilter(
        {
          all: [{ field: "sender_email", op: "ends_with", value: "@other.com" }],
        },
        sampleEvent,
      ),
    ).toBe(false);
  });
});

describe("evaluateStepCondition", () => {
  const context: RunContext = {
    trigger: sampleEvent,
    steps: {
      classify: { is_parcel: true, tracking_code: "1Z999" },
    },
  };

  it("evaluates truthy conditions", () => {
    expect(evaluateStepCondition({ path: "steps.classify.is_parcel", op: "truthy" }, context)).toBe(
      true,
    );
  });

  it("evaluates eq conditions", () => {
    expect(
      evaluateStepCondition(
        { path: "steps.classify.tracking_code", op: "eq", value: "1Z999" },
        context,
      ),
    ).toBe(true);
  });
});

describe("resolveRowValues", () => {
  it("resolves trigger and step templates", () => {
    const context: RunContext = {
      trigger: sampleEvent,
      steps: {
        classify: { tracking_code: "1Z999", carrier: "UPS" },
      },
    };

    expect(
      resolveRowValues(context, {
        tracking_code: "{{steps.classify.tracking_code}}",
        source_email_id: "{{trigger.rowId}}",
        delivery_status: "in_transit",
      }),
    ).toEqual({
      tracking_code: "1Z999",
      source_email_id: 1,
      delivery_status: "in_transit",
    });
  });
});

describe("validateAutomationDefinition", () => {
  it("rejects reserved entity targets", () => {
    expect(() =>
      validateAutomationDefinition({
        version: 1,
        trigger: { type: "row.created", entity: "email" },
        steps: [
          {
            key: "bad",
            type: "insert_row",
            entity: "email",
            values: { subject: "nope" },
          },
        ],
      }),
    ).toThrow(/reserved/i);
  });
});

describe("runAgentStepSchema", () => {
  it("accepts outputSchema-only steps", () => {
    expect(() =>
      validateAutomationDefinition({
        version: 1,
        trigger: { type: "row.created", entity: "email" },
        steps: [
          {
            key: "classify",
            type: "run_agent",
            prompt: "Classify this email",
            includeTriggerRow: true,
            outputSchema: {
              is_parcel: { type: "boolean" },
              tracking_code: { type: "string" },
            },
          },
        ],
      }),
    ).not.toThrow();
  });

  it("rejects run_agent without outputSchema or tools", () => {
    expect(() =>
      automationStepSchema.parse({
        key: "classify",
        type: "run_agent",
        prompt: "Classify this email",
      }),
    ).toThrow(/outputSchema and\/or tools/);
  });
});

describe("parseAgentOutput", () => {
  const schema = {
    is_parcel: { type: "boolean" },
    tracking_code: { type: "string" },
  };

  it("accepts values that match outputSchema types", () => {
    expect(parseAgentOutput({ is_parcel: true, tracking_code: "1Z999" }, schema)).toEqual({
      is_parcel: true,
      tracking_code: "1Z999",
    });
  });

  it("rejects wrong-typed values", () => {
    expect(() => parseAgentOutput({ is_parcel: "false", tracking_code: "1Z999" }, schema)).toThrow(
      /boolean/i,
    );
  });
});

describe("parseWebhookResponseBody", () => {
  it("parses JSON bodies", () => {
    expect(parseWebhookResponseBody('{"ok":true}')).toEqual({ ok: true });
  });

  it("returns plain text bodies without throwing", () => {
    expect(parseWebhookResponseBody("accepted")).toBe("accepted");
  });
});
