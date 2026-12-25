import { describe, expect, it } from "vite-plus/test";

import { isIntegrationReservedEntityName } from "./reserved-names.ts";

describe("integration reserved entity names", () => {
  it("identifies reserved integration entity names", () => {
    expect(isIntegrationReservedEntityName("email")).toBe(true);
    expect(isIntegrationReservedEntityName("person")).toBe(true);
    expect(isIntegrationReservedEntityName("company")).toBe(false);
  });
});
