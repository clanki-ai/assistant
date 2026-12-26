import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { requirePositiveIntParam } from "./params.ts";

it.effect("reads an id from the path, and refuses anything else", () =>
  Effect.gen(function* () {
    expect(yield* requirePositiveIntParam("7", "row id")).toBe(7);
    for (const raw of ["0", "-1", "abc", "1.5", "42abc"]) {
      expect(yield* Effect.flip(requirePositiveIntParam(raw, "row id"))).toMatchObject({
        message: "Invalid row id",
        code: "validation_error",
        status: 400,
      });
    }
  }),
);
