import * as Schema from "effect/Schema";

/** What can change on the server while an app is open. Whoever writes announces it, once it is saved. */
export const topics = {
  /** Also their columns, and the links between them. */
  entities: "entities",
  /** Which rows an entity has, and what is in them. */
  rows: (entity: string) => `rows:${entity}` as const,
} as const;

export type Topic = (typeof topics)["entities"] | ReturnType<(typeof topics)["rows"]>;

/** `following` comes first. What changed before that is not told. */
export const changeEventSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("following") }),
  // Of any name, because the server can be newer than the app.
  Schema.Struct({ type: Schema.Literal("changed"), topics: Schema.Array(Schema.String) }),
]);

export type ChangeEvent = typeof changeEventSchema.Type;
