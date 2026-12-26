import { describe, expect, it } from "vite-plus/test";

import { formatWhenCondition, getStepFieldMappingGroups } from "./display.ts";

describe("automation step display", () => {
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
    expect(getStepFieldMappingGroups(step)).toStrictEqual([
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
