import { topics } from "@clanki/contracts/topics";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { announce } from "@clanki/db/changes";
import { handleJob, JobPostponed } from "@clanki/engine/jobs";
import * as Effect from "effect/Effect";

import { scheduledTaskJob } from "./scheduled-tasks.ts";
import { taskRetryJob } from "./task-retries.ts";
import { retryTask, startThreadTask } from "./start-from-job.ts";
import { NoRoomForTask } from "./turns.ts";

const postponeWithoutRoom = <E>(error: E) =>
  error instanceof NoRoomForTask ? new JobPostponed(error.message) : error;

/** For the job runner. */
export const chatJobs = [
  handleJob(scheduledTaskJob, {
    run: ({ userId, ...task }) =>
      startThreadTask(userId, null, task).pipe(
        // Also without an AI, so that it is not lost before the user has set one up.
        Effect.mapError((error) => new JobPostponed(error.message)),
        Effect.andThen(Effect.sync(() => announce([topics.scheduledTasks]))),
      ),
  }),
  handleJob(taskRetryJob, {
    run: (retry) => retryTask(retry).pipe(Effect.mapError(postponeWithoutRoom)),
  }),
];

/** For a job that starts a task in the thread. Fails with `JobPostponed` when there is no room. */
export const startTask = ({
  userId,
  modelChoice,
  title,
  brief,
}: {
  userId: string;
  modelChoice: ModelChoice;
  title: string;
  brief: string;
}) =>
  startThreadTask(userId, modelChoice, {
    id: crypto.randomUUID(),
    callId: null,
    title,
    brief,
  }).pipe(Effect.mapError(postponeWithoutRoom));
