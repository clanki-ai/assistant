import { describe, expect, it } from "vite-plus/test";

import type { OntologyEvent } from "@clanki/contracts/ontology/types";

import { buildAgentContextPrompt } from "./context.ts";
import { parseWebhookResponseBody } from "./response-body.ts";
import { evaluateStepCondition } from "./conditions.ts";
import { matchesFilter } from "./filters.ts";
import { formatUpstreamError } from "./diagnostics.ts";
import { parseAgentOutput, toStructuredOutputJsonSchema } from "./output-schema.ts";
import { resolveRowValues } from "./templates.ts";
import { automationStepSchema, type RunContext } from "@clanki/contracts/automations/types";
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
  occurredAt: "2026-01-01T00:00:00.000Z",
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
    ).toStrictEqual({
      tracking_code: "1Z999",
      source_email_id: 1,
      delivery_status: "in_transit",
    });
  });
});

describe("validateAutomationDefinition", () => {
  const classifyStep = {
    key: "classify",
    type: "run_agent" as const,
    prompt: "Classify this email",
    context: [
      {
        source: "path" as const,
        path: "trigger.row",
        fields: ["subject", "sender_email", "body_text"],
      },
    ],
    outputSchema: {
      is_parcel: { type: "boolean" },
      tracking_code: { type: "string" },
    },
  };

  const validDefinition = {
    version: 1 as const,
    trigger: { type: "row.created" as const, entity: "email" },
    steps: [
      classifyStep,
      {
        key: "sync_parcel",
        type: "upsert_row" as const,
        entity: "parcel",
        when: { path: "steps.classify.is_parcel", op: "truthy" as const },
        matchOn: { tracking_code: "{{steps.classify.tracking_code}}" },
        values: { delivery_status: "in_transit" },
      },
    ],
  };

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

  it("accepts valid step and trigger references", () => {
    expect(() => validateAutomationDefinition(validDefinition)).not.toThrow();
  });

  it("rejects unknown step keys", () => {
    expect(() =>
      validateAutomationDefinition({
        ...validDefinition,
        steps: [
          classifyStep,
          {
            key: "sync_parcel",
            type: "upsert_row",
            entity: "parcel",
            matchOn: { tracking_code: "{{steps.missing.tracking_code}}" },
            values: { delivery_status: "in_transit" },
          },
        ],
      }),
    ).toThrow(/Unknown step key "missing"/);
  });

  it("rejects forward references to later steps", () => {
    expect(() =>
      validateAutomationDefinition({
        ...validDefinition,
        steps: [
          {
            key: "sync_parcel",
            type: "upsert_row",
            entity: "parcel",
            matchOn: { tracking_code: "{{steps.classify.tracking_code}}" },
            values: { delivery_status: "in_transit" },
          },
          classifyStep,
        ],
      }),
    ).toThrow(/referenced before it runs/);
  });

  it("rejects unknown run_agent output fields", () => {
    expect(() =>
      validateAutomationDefinition({
        ...validDefinition,
        steps: [
          classifyStep,
          {
            key: "sync_parcel",
            type: "upsert_row",
            entity: "parcel",
            matchOn: { tracking_code: "{{steps.classify.unknown_field}}" },
            values: { delivery_status: "in_transit" },
          },
        ],
      }),
    ).toThrow(/Unknown output field "unknown_field"/);
  });

  it("rejects invalid trigger paths", () => {
    expect(() =>
      validateAutomationDefinition({
        ...validDefinition,
        steps: [
          classifyStep,
          {
            key: "sync_parcel",
            type: "insert_row",
            entity: "parcel",
            values: { source_email_id: "{{trigger.missing}}" },
          },
        ],
      }),
    ).toThrow(/Unknown trigger field "missing"/);
  });

  it("accepts row mutation row.id references from prior steps", () => {
    expect(() =>
      validateAutomationDefinition({
        version: 1,
        trigger: { type: "row.created", entity: "email" },
        steps: [
          classifyStep,
          {
            key: "create_parcel",
            type: "insert_row",
            entity: "parcel",
            values: { tracking_code: "{{steps.classify.tracking_code}}" },
          },
          {
            key: "link_parcel",
            type: "update_row",
            entity: "parcel",
            rowId: "{{steps.create_parcel.row.id}}",
            values: { delivery_status: "linked" },
          },
        ],
      }),
    ).not.toThrow();
  });

  it("rejects invalid row mutation meta fields", () => {
    expect(() =>
      validateAutomationDefinition({
        version: 1,
        trigger: { type: "row.created", entity: "email" },
        steps: [
          {
            key: "create_parcel",
            type: "insert_row",
            entity: "parcel",
            values: { tracking_code: "1Z999" },
          },
          {
            key: "link_parcel",
            type: "update_row",
            entity: "parcel",
            rowId: "{{steps.create_parcel.updated}}",
            values: { delivery_status: "linked" },
          },
        ],
      }),
    ).toThrow(/Unknown output field "updated"/);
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
            context: [
              {
                source: "path",
                path: "trigger.row",
                fields: ["subject", "sender_email", "body_text"],
              },
            ],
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

describe("toStructuredOutputJsonSchema", () => {
  it("wraps shorthand schemas for strict structured output", () => {
    expect(
      toStructuredOutputJsonSchema({
        is_parcel: { type: "boolean" },
        tracking_code: { type: "string" },
      }),
    ).toStrictEqual({
      type: "object",
      properties: {
        is_parcel: { type: "boolean" },
        tracking_code: { type: "string" },
      },
      required: ["is_parcel", "tracking_code"],
      additionalProperties: false,
    });
  });
});

describe("formatUpstreamError", () => {
  it("formats provider SDK errors into a single information-rich line", () => {
    class FakeApiError extends Error {
      status = 400;
      code = "invalid_request";
    }

    const error = new FakeApiError("Invalid input");

    const formatted = formatUpstreamError(error);
    expect(formatted).toContain("Invalid input");
    expect(formatted).toContain("FakeApiError");
    expect(formatted).toContain("status 400");
    expect(formatted).toContain("code invalid_request");
  });

  it("renders the cause chain when present", () => {
    const error = new Error("wrapper", { cause: new Error("Connection error.") });

    expect(formatUpstreamError(error)).toBe("wrapper; caused by Connection error.");
  });
});

describe("buildAgentContextPrompt", () => {
  const context: RunContext = {
    trigger: {
      ...sampleEvent,
      row: {
        ...sampleEvent.row,
        body_html: "<p>ignored</p>",
        body_text: "x".repeat(9_000),
      },
    },
    steps: {
      classify: { is_parcel: true, tracking_code: "1Z999" },
    },
  };

  it("builds path-based sections with field selection and defaults", async () => {
    const prompt = await buildAgentContextPrompt(context, [
      {
        source: "path",
        path: "trigger.row",
        fields: ["subject", "body_text"],
      },
      {
        source: "path",
        path: "steps.classify",
      },
    ]);

    expect(prompt).toContain("## trigger.row");
    expect(prompt).toContain('"subject": "Parcel update"');
    expect(prompt).toContain(`${"x".repeat(8_000)}…`);
    expect(prompt).not.toContain("body_html");
    expect(prompt).toContain("## steps.classify");
    expect(prompt).toContain('"tracking_code": "1Z999"');
  });

  it("returns an empty string when no context items are configured", async () => {
    await expect(buildAgentContextPrompt(context, [])).resolves.toBe("");
  });
});

describe("parseAgentOutput", () => {
  const schema = {
    is_parcel: { type: "boolean" },
    tracking_code: { type: "string" },
  };

  it("accepts values that match outputSchema types", () => {
    expect(parseAgentOutput({ is_parcel: true, tracking_code: "1Z999" }, schema)).toStrictEqual({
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
    expect(parseWebhookResponseBody('{"ok":true}')).toStrictEqual({ ok: true });
  });

  it("returns plain text bodies without throwing", () => {
    expect(parseWebhookResponseBody("accepted")).toBe("accepted");
  });
});
