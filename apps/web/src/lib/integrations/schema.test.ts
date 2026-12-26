import { describe, expect, it } from "vite-plus/test";

import { AppError } from "@clanki/contracts/errors";
import { findMissingContractColumns } from "./schema-validation.ts";

describe("findMissingContractColumns", () => {
  it("returns columns that are absent from the existing entity", () => {
    const missing = findMissingContractColumns(
      [{ name: "email", type: "text", required: true }],
      [
        { name: "email", type: "text", required: true },
        { name: "name", type: "text", required: false },
      ],
    );

    expect(missing).toStrictEqual([{ name: "name", type: "text", required: false }]);
  });

  it("throws when an existing column has the wrong type", () => {
    expect(() =>
      findMissingContractColumns(
        [{ name: "received_at", type: "text", required: true }],
        [{ name: "received_at", type: "integer", required: true }],
      ),
    ).toThrow(AppError);
  });

  it("throws when a contract column is required but the existing column is optional", () => {
    expect(() =>
      findMissingContractColumns(
        [{ name: "subject", type: "text", required: false }],
        [{ name: "subject", type: "text", required: true }],
      ),
    ).toThrow(AppError);
  });
});
