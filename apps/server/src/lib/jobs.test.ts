import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";

import { jobs } from "@clanki/db/jobs-schema";
import { openTestDatabase } from "@clanki/db/testing";
import { enqueueJob, JobRunner } from "@clanki/engine/jobs";
import { mailSyncJob } from "@clanki/integrations/mail/job";
import { EntityNotFound } from "@clanki/ontology/entities";
import { runEffect, stopServices } from "#/lib/services.ts";

vi.mock(import("@clanki/integrations/mail/mail-sync"), async (importOriginal) => ({
  ...(await importOriginal()),
  runMailSyncJob: () => Effect.fail(new EntityNotFound("Not found")),
}));

it("reports a job that fails for good, also with an expected error", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const database = await openTestDatabase();
  await enqueueJob(database.db, mailSyncJob, { integrationId: 1 });
  // Leaves one more.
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
