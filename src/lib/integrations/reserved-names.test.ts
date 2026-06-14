import { describe, expect, it } from "vitest";

import {
  isIntegrationReservedEntityName,
  listIntegrationReservedEntityNames,
} from "./reserved-names.ts";

describe("integration reserved entity names", () => {
  it("lists entity names from all integration contracts", () => {
    expect(listIntegrationReservedEntityNames()).toEqual(["email", "person"]);
  });

  it("identifies reserved integration entity names", () => {
    expect(isIntegrationReservedEntityName("email")).toBe(true);
    expect(isIntegrationReservedEntityName("person")).toBe(true);
    expect(isIntegrationReservedEntityName("company")).toBe(false);
  });
});
