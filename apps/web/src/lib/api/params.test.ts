import { describe, expect, it } from "vite-plus/test";

import {
  parsePositiveIntFromNumber,
  parsePositiveIntParam,
  requirePositiveIntFromNumber,
  requirePositiveIntParam,
} from "./params.ts";
import { AppError } from "@clanki/contracts/errors";

describe("parsePositiveIntParam", () => {
  it("parses valid positive integers", () => {
    expect(parsePositiveIntParam("42")).toBe(42);
  });

  it("returns null for invalid values", () => {
    expect(parsePositiveIntParam("0")).toBeNull();
    expect(parsePositiveIntParam("-1")).toBeNull();
    expect(parsePositiveIntParam("abc")).toBeNull();
    expect(parsePositiveIntParam("1.5")).toBeNull();
    expect(parsePositiveIntParam("42abc")).toBeNull();
  });
});

describe("parsePositiveIntFromNumber", () => {
  it("parses valid positive integers", () => {
    expect(parsePositiveIntFromNumber("42")).toBe(42);
  });

  it("returns null for invalid values", () => {
    expect(parsePositiveIntFromNumber("0")).toBeNull();
    expect(parsePositiveIntFromNumber("-1")).toBeNull();
    expect(parsePositiveIntFromNumber("abc")).toBeNull();
    expect(parsePositiveIntFromNumber("1.5")).toBeNull();
  });
});

describe("requirePositiveIntParam", () => {
  it("returns parsed id for valid values", () => {
    expect(requirePositiveIntParam("7", "integration id")).toBe(7);
  });

  it("throws AppError for invalid values", () => {
    expect(() => requirePositiveIntParam("0", "integration id")).toThrow(
      new AppError("Invalid integration id", "validation_error", 400),
    );
    expect(() => requirePositiveIntParam("1.5", "integration id")).toThrow(
      new AppError("Invalid integration id", "validation_error", 400),
    );
  });
});

describe("requirePositiveIntFromNumber", () => {
  it("returns parsed id for valid values", () => {
    expect(requirePositiveIntFromNumber("7", "row id")).toBe(7);
  });

  it("throws AppError for invalid values", () => {
    expect(() => requirePositiveIntFromNumber("1.5", "row id")).toThrow(
      new AppError("Invalid row id", "validation_error", 400),
    );
  });
});
