import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { expect, it, vi } from "vite-plus/test";

import { jobs } from "@clanki/db/schema";
import { openTestDatabase } from "@clanki/db/testing";
import { enqueueJob, JobRunner } from "@clanki/engine/jobs";
import { EntityNotFound } from "@clanki/ontology/entities";
import { runEffect, stopServices } from "#/lib/services.ts";

vi.mock(import("@clanki/integrations"), async (importOriginal) => ({
  ...(await importOriginal()),
  integrationJobs: [
    {
      name: "mail-sync",
      run: () => Effect.fail(new EntityNotFound("Not found")),
      onFailed: () => Effect.void,
    },
  ],
}));

it("reports a job that fails for good, also with an expected error", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const database = await openTestDatabase();
  await enqueueJob(database.db, { name: "mail-sync", payload: Schema.Struct({}) }, {});
  await database.db.update(jobs).set({ attempts: 5 });

  await runEffect(JobRunner.use(({ start }) => start));

  await vi.waitFor(() =>
    expect(log).toHaveBeenCalledWith(
      expect.any(EntityNotFound),
      expect.objectContaining({ jobType: "mail-sync" }),
    ),
  );
  await stopServices();
  database.dispose();
});
