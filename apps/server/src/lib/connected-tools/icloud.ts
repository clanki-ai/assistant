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
import {
  IcloudNotReached,
  IcloudUnanswered,
  NothingToChange,
} from "@clanki/integrations/icloud/errors";
import { changeEventInput, deleteEventInput } from "@clanki/integrations/icloud/tool-inputs";
import {
  callIcloudTool,
  findAddInput,
  findIcloudSchemas,
  ICLOUD_DESCRIPTIONS,
} from "@clanki/integrations/icloud/tools";
import * as Effect from "effect/Effect";

import { definePlannedTool } from "#/lib/agent-tools/define.ts";

import type { ToolSource } from "./source.ts";

const { id: serverId, name: server, host } = ICLOUD_SERVICE;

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

const descriptions = new Map(Object.entries(ICLOUD_DESCRIPTIONS));

export const icloudTools: ToolSource = {
  findByName: (_userId, name) => {
    const [prefix, tool = ""] = name.split("__");
    return Effect.succeed(prefix === ICLOUD_PREFIX ? { serverId, tool } : null);
  },
  describe: (userId, { tool }) =>
    Effect.map(
      findIcloudSchemas(userId, tool),
      (schemas) => schemas && { server, description: descriptions.get(tool) ?? null, ...schemas },
    ),
  call: callIcloudTool,
  // Also without an answer: the same call again does nothing twice.
  canCallAgain: (error) => error instanceof IcloudNotReached || error instanceof IcloudUnanswered,
};
