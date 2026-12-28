import {
  addEventPlanSchema,
  changeEventPlanSchema,
  deleteEventPlanSchema,
  ICLOUD_PREFIX,
  ICLOUD_SERVICE,
} from "@clanki/contracts/integrations/icloud-events";
import { toToolInput } from "@clanki/contracts/tool-input";
import {
  addEvent,
  changeEvent,
  deleteEvent,
  planAddition,
  planChange,
  planDeletion,
} from "@clanki/integrations/icloud/events";
import { NothingToChange } from "@clanki/integrations/icloud/errors";
import { changeEventInput, deleteEventInput } from "@clanki/integrations/icloud/tool-inputs";
import {
  findIcloudSchemas,
  findAddInput,
  ICLOUD_DESCRIPTIONS,
} from "@clanki/integrations/icloud/tools";
import * as Effect from "effect/Effect";

import { definePlannedTool } from "./define.ts";

const { id, name: server, host } = ICLOUD_SERVICE;

const identify = (tool: keyof typeof ICLOUD_DESCRIPTIONS) => ({
  name: `${ICLOUD_PREFIX}__${tool}`,
  origin: { server, host, tool },
  description: ICLOUD_DESCRIPTIONS[tool],
});

export const createIcloudTools = Effect.fnUntraced(function* (userId: string) {
  const addInput = yield* findAddInput(userId);
  if (!addInput) {
    return [];
  }
  const source = { type: "chat", userId } as const;
  return [
    definePlannedTool({
      ...identify("add_event"),
      inputSchema: toToolInput(addInput),
      prepare: (input) => planAddition(userId, input),
      planSchema: toToolInput(addEventPlanSchema),
      run: (plan) =>
        Effect.map(addEvent(userId, plan, crypto.randomUUID(), source), (event) => ({
          added: true,
          event,
        })),
    }),
    definePlannedTool({
      ...identify("change_event"),
      inputSchema: toToolInput(changeEventInput),
      prepare: (input) =>
        Effect.filterOrFail(
          planChange(userId, input),
          ({ after }) => Object.keys(after).length > 0,
          () => new NothingToChange(),
        ),
      planSchema: toToolInput(changeEventPlanSchema),
      run: (plan) => Effect.as(changeEvent(userId, plan, source), { changed: true }),
    }),
    definePlannedTool({
      ...identify("delete_event"),
      inputSchema: toToolInput(deleteEventInput),
      prepare: (input) => planDeletion(userId, input),
      planSchema: toToolInput(deleteEventPlanSchema),
      run: (plan) => Effect.as(deleteEvent(userId, plan, source), { deleted: true }),
    }),
  ];
});

/** What an automation needs to use one of them, or null for a tool of someone else. */
export const describeIcloudTool = Effect.fnUntraced(function* (userId: string, name: string) {
  const [prefix, tool = ""] = name.split("__");
  const schemas = prefix === ICLOUD_PREFIX ? yield* findIcloudSchemas(userId, tool) : null;
  const description = new Map(Object.entries(ICLOUD_DESCRIPTIONS)).get(tool);
  return schemas
    ? {
        serverId: id,
        server,
        tool,
        description,
        inputSchema: schemas.input,
        outputSchema: schemas.output,
      }
    : null;
});
