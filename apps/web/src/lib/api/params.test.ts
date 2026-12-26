import { describe, expect, it } from "vite-plus/test";

import { AppError } from "@clanki/contracts/errors";

import { requirePositiveIntParam } from "./params.ts";

describe("requirePositiveIntParam", () => {
  it("returns parsed id for valid values", () => {
    expect(requirePositiveIntParam("7", "row id")).toBe(7);
  });

  it.each(["0", "-1", "abc", "1.5", "42abc"])("throws AppError for %s", (raw) => {
    expect(() => requirePositiveIntParam(raw, "row id")).toThrow(
      new AppError("Invalid row id", "validation_error", 400),
    );
  });
});
