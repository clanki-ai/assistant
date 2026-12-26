import { describe, expect, it } from "vite-plus/test";

import { AppError } from "@clanki/contracts/errors";

import { runAgentTool } from "./run.ts";

describe("runAgentTool", () => {
  it("lets the model see why the app refused something", async () => {
    const result = runAgentTool(() =>
      Promise.reject(new AppError("Entity already exists", "entity_exists", 409)),
    );

    await expect(result).rejects.toThrow("Entity already exists");
  });

  it("does not show the model the details of an unexpected error", async () => {
    const result = runAgentTool(() =>
      Promise.reject(new Error("SQLITE_IOERR: /home/ada/.data/clanki.db")),
    );

    await expect(result).rejects.toThrow(/^An unexpected error occurred$/);
  });
});
