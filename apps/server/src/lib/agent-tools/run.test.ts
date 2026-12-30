import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";

import { AppError } from "@clanki/contracts/errors";

import { runAgentTool } from "./run.ts";

describe("runAgentTool", () => {
  it("lets the model see why the app refused something", async () => {
    const result = Effect.runPromise(
      runAgentTool(Effect.fail(new AppError("Entity already exists", "entity_exists", 409))),
    );

    await expect(result).rejects.toThrow("Entity already exists");
  });

  it("does not show the model the details of an unexpected error", async () => {
    const result = Effect.runPromise(
      runAgentTool(Effect.die(new Error("SQLITE_IOERR: /home/ada/.data/clanki.db"))),
    );

    await expect(result).rejects.toThrow(/^Something went wrong in Clanki$/);
  });
});
