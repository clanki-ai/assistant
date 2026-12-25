import { describe, expect, it } from "vite-plus/test";

import {
  formatStepDetailLines,
  formatStepSummary,
  formatStepTypeLabel,
  formatWhenCondition,
  getStepFieldMappingGroups,
} from "./display.ts";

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
