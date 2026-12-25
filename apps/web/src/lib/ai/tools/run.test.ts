import { describe, expect, it } from "vite-plus/test";

import { AppError } from "#/lib/errors.ts";

import { runOntologyTool } from "./run.ts";

describe("runOntologyTool", () => {
  it("lets the model see why the app refused something", async () => {
    const result = runOntologyTool(async () => {
      throw new AppError("Entity already exists", "entity_exists", 409);
    });

    await expect(result).rejects.toThrow("Entity already exists");
  });

  it("does not show the model the details of an unexpected error", async () => {
    const result = runOntologyTool(async () => {
      throw new Error("SQLITE_IOERR: /home/ada/.data/ontology.db");
    });

    await expect(result).rejects.toThrow(/^An unexpected error occurred$/);
  });
});
