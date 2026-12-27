import * as Schema from "effect/Schema";

/** What can change on the server while an app is open. Whoever writes announces it, once it is saved. */
export const topics = {
  /** Also their columns, and the links between them. */
  entities: "entities",
  /** Which rows an entity has, and what is in them. */
  rows: (entity: string) => `rows:${entity}` as const,
  /** Which chats there are, and what the list says about each. */
  chats: "chats",
  /** Not each piece of an answer that is being written: the events of the chat have those. */
  chat: (chatId: string) => `chat:${chatId}` as const,
} as const;

export type Topic =
  | (typeof topics)["entities" | "chats"]
  | ReturnType<(typeof topics)["rows" | "chat"]>;

/** `following` comes first. What changed before that is not told. */
export const changeEventSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("following") }),
  // Of any name, because the server can be newer than the app.
  Schema.Struct({ type: Schema.Literal("changed"), topics: Schema.Array(Schema.String) }),
]);

export type ChangeEvent = typeof changeEventSchema.Type;
