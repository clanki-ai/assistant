import { expect, it } from "vite-plus/test";

import { AppError } from "@clanki/contracts/errors";

import { requirePositiveIntParam } from "./params.ts";

it("reads an id from the path, and refuses anything else", () => {
  expect(requirePositiveIntParam("7", "row id")).toBe(7);
  for (const raw of ["0", "-1", "abc", "1.5", "42abc"]) {
    expect(() => requirePositiveIntParam(raw, "row id")).toThrow(
      new AppError("Invalid row id", "validation_error", 400),
    );
  }
});
