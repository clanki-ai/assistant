import { describe, expect, it } from "vitest";

import { buildAgentContextPrompt } from "./context.ts";
import { parseWebhookResponseBody } from "./response-body.ts";
import { evaluateStepCondition } from "./conditions.ts";
import { matchesFilter } from "./filters.ts";
import {
  buildAutomationStepFailureDiagnostics,
  formatUpstreamError,
  summarizeError,
  summarizeOutputSchema,
} from "./diagnostics.ts";
import {
  formatStepDetailLines,
  formatStepSummary,
  formatStepTypeLabel,
  formatWhenCondition,
  getStepFieldMappingGroups,
} from "./display.ts";
import { parseAgentOutput, toStructuredOutputJsonSchema } from "./output-schema.ts";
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

describe("formatStepSummary", () => {
  it("labels row mutations with operation type and entity", () => {
    expect(
      formatStepSummary({
        key: "create_parcel",
        type: "insert_row",
        entity: "parcel",
        values: { tracking_code: "{{steps.classify.tracking_code}}" },
      }),
    ).toBe("Insert row → parcel");

    expect(
      formatStepSummary({
        key: "sync_parcel",
        type: "upsert_row",
        entity: "parcel",
        matchOn: { tracking_code: "{{steps.classify.tracking_code}}" },
        values: { delivery_status: "{{steps.classify.delivery_status}}" },
      }),
    ).toBe("Upsert row → parcel");
  });

  it("exposes operation type separately from step key", () => {
    const step = {
      key: "create_parcel",
      type: "insert_row" as const,
      entity: "parcel",
      values: { tracking_code: "1Z999" },
    };

    expect(formatStepTypeLabel(step)).toBe("Insert row");
    expect(formatStepDetailLines(step)).toEqual(['Values: tracking_code = "1Z999"']);
    expect(getStepFieldMappingGroups(step)).toEqual([
      {
        title: "Set values",
        mappings: [{ field: "tracking_code", value: "1Z999" }],
      },
    ]);
  });

  it("formats when conditions and upsert field groups", () => {
    const step = {
      key: "sync_parcel",
      type: "upsert_row" as const,
      entity: "parcel",
      when: { path: "steps.classify.is_parcel", op: "truthy" as const },
      matchOn: { tracking_code: "{{steps.classify.tracking_code}}" },
      values: { delivery_status: "{{steps.classify.delivery_status}}" },
    };

    expect(formatWhenCondition(step.when)).toBe("steps.classify.is_parcel truthy");
    expect(getStepFieldMappingGroups(step)).toEqual([
      {
        title: "Match on",
        mappings: [{ field: "tracking_code", value: "{{steps.classify.tracking_code}}" }],
      },
      {
        title: "Set values",
        mappings: [{ field: "delivery_status", value: "{{steps.classify.delivery_status}}" }],
      },
    ]);
  });
});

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
  it("wraps shorthand schemas for Workers AI strict structured output", () => {
    expect(
      toStructuredOutputJsonSchema({
        is_parcel: { type: "boolean" },
        tracking_code: { type: "string" },
      }),
    ).toEqual({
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

describe("automation diagnostics", () => {
  it("summarizes output schemas with unsupported property hints", () => {
    expect(
      summarizeOutputSchema({
        type: "object",
        properties: {
          is_parcel: { type: "boolean" },
          unknown_shape: {},
        },
        required: ["is_parcel"],
      }),
    ).toEqual({
      propertyCount: 2,
      properties: {
        is_parcel: "boolean",
        unknown_shape: "unknown",
      },
      required: ["is_parcel"],
      unsupportedProperties: ["unknown_shape"],
    });
  });

  it("summarizes error cause chains", () => {
    const cause = new Error("provider rejected request");
    const error = new Error("Invalid input", { cause });

    expect(summarizeError(error)).toEqual({
      name: "Error",
      message: "Invalid input",
      cause: {
        name: "Error",
        message: "provider rejected request",
      },
    });
  });

  it("extracts status, code, and body from provider SDK errors", () => {
    class FakeApiError extends Error {
      status = 400;
      code = "invalid_request";
      type = "invalid_request_error";
      requestID = "req-123";
      error = { message: "Invalid input", code: "invalid_request" };
    }

    const error = new FakeApiError("400 Invalid input");

    expect(summarizeError(error)).toMatchObject({
      constructorName: "FakeApiError",
      status: 400,
      code: "invalid_request",
      type: "invalid_request_error",
      requestId: "req-123",
      responseBody: { message: "Invalid input", code: "invalid_request" },
    });
  });

  it("formats upstream errors into a single information-rich line", () => {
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

  it("builds diagnostics without row values", () => {
    const diagnostics = buildAutomationStepFailureDiagnostics({
      automationId: 1,
      runId: 2,
      workflowInstanceId: "run-2",
      step: {
        key: "classify",
        type: "run_agent",
        prompt: "Classify this email",
        context: [{ source: "path", path: "trigger.row", fields: ["subject", "body_text"] }],
        outputSchema: {
          is_parcel: { type: "boolean" },
          tracking_code: { type: "string" },
        },
      },
      stepIndex: 0,
      stepCount: 2,
      trigger: sampleEvent,
      stepResults: {},
      error: new Error("Invalid input"),
    });

    expect(JSON.stringify(diagnostics)).not.toContain("Tracking 1Z999");
    expect(diagnostics).toMatchObject({
      automationId: 1,
      runId: 2,
      workflowInstanceId: "run-2",
      trigger: {
        rowKeys: ["subject", "sender_email", "body_text"],
      },
      completedStepKeys: [],
      step: {
        key: "classify",
        type: "run_agent",
        promptLength: 19,
      },
      error: {
        message: "Invalid input",
      },
    });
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
