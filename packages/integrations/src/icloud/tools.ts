import { createHash } from "node:crypto";

import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { ICLOUD_SERVICE } from "@clanki/contracts/integrations/icloud-events";
import { describeIssues, jsonRecordSchema, parseUnknown } from "@clanki/contracts/parse";
import { toToolInput } from "@clanki/contracts/tool-input";
import { BuiltInTools, type ToolSchemas } from "@clanki/engine/automations/connected-tools";

import { EventNotFound, InvalidEvent } from "./errors.ts";
import { addEvent, planAddition, planAndChange, planAndDelete } from "./events.ts";
import { AUTOMATION_UID, findAccounts, listIcloudCalendars } from "./icloud-sync.ts";
import { changeEventInput, createAddEventInput, deleteEventInput } from "./tool-inputs.ts";

export const ICLOUD_DESCRIPTIONS = {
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

const createSchemas = (calendars: readonly string[]) =>
  new Map<string, ToolSchemas>([
    [
      "add_event",
      { input: toJson(createAddEventInput(calendars)), output: toJson(addedEventSchema) },
    ],
    ["change_event", { input: toJson(changeEventInput), output: toJson(doneSchema) }],
    ["delete_event", { input: toJson(deleteEventInput), output: toJson(doneSchema) }],
  ]);

/** Null when the AI cannot use the calendars now, such as while Apple refuses the password. */
export const findAddInput = Effect.fnUntraced(function* (userId: string) {
  const found = yield* findCalendars(userId);
  return found && found.account.status !== "error" ? createAddEventInput(found.names) : null;
});

/** Null for a tool that does not exist, or when iCloud is not connected. */
export const findIcloudSchemas = Effect.fnUntraced(function* (userId: string, tool: string) {
  const found = yield* findCalendars(userId);
  return (found && createSchemas(found.names).get(tool)) ?? null;
});

export const icloudStepTools = Layer.succeed(BuiltInTools, {
  findSchemas: (userId, { serverId, tool }) =>
    serverId === ICLOUD_SERVICE.id ? findIcloudSchemas(userId, tool) : Effect.succeed(null),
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
}: {
  userId: string;
  tool: string;
  input: Record<string, unknown>;
  id: string;
  automationRunId: number;
}) {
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
