import { createHash } from "node:crypto";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { AppError } from "@clanki/contracts/errors";
import {
  type AddEventPlan,
  addEventPlanSchema,
  type ChangeEventPlan,
  changeEventPlanSchema,
  type DeleteEventPlan,
  deleteEventPlanSchema,
} from "@clanki/contracts/integrations/icloud-events";
import { describeIssues, jsonRecordSchema, parseUnknown } from "@clanki/contracts/parse";
import { toToolInput } from "@clanki/contracts/tool-input";
import type { ToolCall, ToolSchemas } from "@clanki/engine/automations";

import {
  EventNotFound,
  IcloudNotReached,
  IcloudUnanswered,
  InvalidEvent,
  NothingToChange,
} from "./errors.ts";
import {
  addEvent,
  changeEvent,
  deleteEvent,
  planAddition,
  planAndChange,
  planAndDelete,
  planChange,
  planDeletion,
} from "./events.ts";
import { AUTOMATION_UID, findAccounts, listIcloudCalendars } from "./icloud-sync.ts";
import {
  type AddEventInput,
  type ChangeEventInput,
  changeEventInput,
  createAddEventInput,
  deleteEventInput,
} from "./tool-inputs.ts";

const DESCRIPTIONS = {
  add_event:
    "Add an event to a calendar of the user in iCloud. It cannot have guests, and cannot repeat. The table of events shows it at once, if it starts within a year. Answers with the id of its row, or null.",
  change_event:
    "Change an event in the iCloud calendar of the user: only the fields that you give. An empty location or notes removes it. Of a repeating event, this changes all times, never one: a new start moves them all by as much, on the same day. Say so to the user. It cannot change an event that has guests, add guests, or move an event to another calendar.",
  delete_event:
    "Delete an event from the iCloud calendar of the user. Of a repeating event, this deletes all times, never one. Say so to the user. It cannot delete an event that has guests.",
};

const addedEventSchema = Schema.Struct({ event: Schema.NullOr(Schema.Int) });
const doneSchema = Schema.Struct({ done: Schema.Boolean });

/** Null when iCloud is not connected, or all its calendars are off. */
const findCalendars = Effect.fnUntraced(function* (userId: string) {
  const account = (yield* findAccounts).find((candidate) => candidate.userId === userId);
  const calendars = account ? yield* listIcloudCalendars(account.integrationId) : [];
  const names = calendars.flatMap(({ isSynced, name }) => (isSynced ? [name] : []));
  return account && names.length > 0 ? { account, names: [...new Set(names)] } : null;
});

const toJson = <T>(schema: Schema.Codec<T, unknown>) =>
  parseUnknown(
    jsonRecordSchema,
    toToolInput(schema)["~standard"].jsonSchema.input(),
    "The schema of a tool is not an object",
  );

const describeTools = (calendars: readonly string[]) =>
  new Map<string, ToolSchemas & { description: string }>([
    [
      "add_event",
      {
        description: DESCRIPTIONS.add_event,
        input: toJson(createAddEventInput(calendars)),
        output: toJson(addedEventSchema),
      },
    ],
    [
      "change_event",
      {
        description: DESCRIPTIONS.change_event,
        input: toJson(changeEventInput),
        output: toJson(doneSchema),
      },
    ],
    [
      "delete_event",
      {
        description: DESCRIPTIONS.delete_event,
        input: toJson(deleteEventInput),
        output: toJson(doneSchema),
      },
    ],
  ]);

/**
 * For a chat, where the user approves the plan that `prepare` makes, and `run` does only that. Null
 * when the AI cannot use the calendars now, such as while Apple refuses the password.
 */
export const findIcloudTools = Effect.fnUntraced(function* (userId: string) {
  const found = yield* findCalendars(userId);
  if (!found || found.account.status === "error") {
    return null;
  }
  const source = { type: "chat", userId } as const;
  return {
    add_event: {
      description: DESCRIPTIONS.add_event,
      inputSchema: toToolInput(createAddEventInput(found.names)),
      prepare: (input: AddEventInput) => planAddition(userId, input),
      planSchema: toToolInput(addEventPlanSchema),
      run: (plan: AddEventPlan) =>
        Effect.map(addEvent(userId, plan, crypto.randomUUID(), source), (event) => ({
          added: true,
          event,
        })),
    },
    change_event: {
      description: DESCRIPTIONS.change_event,
      inputSchema: toToolInput(changeEventInput),
      prepare: (input: ChangeEventInput) =>
        Effect.filterOrFail(
          planChange(userId, input),
          ({ after }) => Object.keys(after).length > 0,
          () => new NothingToChange(),
        ),
      planSchema: toToolInput(changeEventPlanSchema),
      run: (plan: ChangeEventPlan) =>
        Effect.as(changeEvent(userId, plan, source), { changed: true }),
    },
    delete_event: {
      description: DESCRIPTIONS.delete_event,
      inputSchema: toToolInput(deleteEventInput),
      prepare: (input: { event: number }) => planDeletion(userId, input),
      planSchema: toToolInput(deleteEventPlanSchema),
      run: (plan: DeleteEventPlan) =>
        Effect.as(deleteEvent(userId, plan, source), { deleted: true }),
    },
  };
});

/** Null for a tool that does not exist, or when iCloud is not connected. */
export const describeIcloudTool = Effect.fnUntraced(function* (userId: string, tool: string) {
  const found = yield* findCalendars(userId);
  return (found && describeTools(found.names).get(tool)) ?? null;
});

const read = <T>(schema: Schema.Codec<T, unknown>, input: unknown) =>
  Schema.decodeUnknownEffect(schema)(input).pipe(
    Effect.mapError(({ issue }) => new InvalidEvent(describeIssues(issue))),
  );

/** For a step of an automation, which the owner approved. The same `id` again adds nothing twice. */
export const callIcloudTool = Effect.fnUntraced(function* ({
  userId,
  tool,
  input,
  id,
  automationRunId,
}: Omit<ToolCall, "serverId">) {
  const source = { type: "automation", userId, automationRunId } as const;
  switch (tool) {
    case "add_event": {
      const calendars = (yield* findCalendars(userId))?.names ?? [];
      const plan = yield* planAddition(userId, yield* read(createAddEventInput(calendars), input));
      const uid = `${AUTOMATION_UID}${createHash("sha256").update(id).digest("hex").slice(0, 40)}`;
      const event = yield* addEvent(userId, plan, uid, source);
      return { text: "The event was added.", structured: { event } };
    }
    case "change_event":
      yield* planAndChange(userId, yield* read(changeEventInput, input), source);
      return { text: "The event was changed.", structured: { done: true } };
    case "delete_event":
      yield* planAndDelete(userId, yield* read(deleteEventInput, input), source);
      return { text: "The event was deleted.", structured: { done: true } };
    default:
      return yield* Effect.fail(new EventNotFound());
  }
});

/** Also without an answer: the same call again does nothing twice. */
export const canCallIcloudToolAgain = (error: AppError) =>
  error instanceof IcloudNotReached || error instanceof IcloudUnanswered;
