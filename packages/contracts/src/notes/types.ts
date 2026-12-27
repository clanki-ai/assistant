import * as Schema from "effect/Schema";

import { trimmed } from "../schema.ts";

const topicSchema = trimmed({ minLength: 1, maxLength: 60 });

export const saveNoteSchema = Schema.Struct({
  topic: topicSchema,
  text: trimmed({ minLength: 1, maxLength: 500 }),
});
export type SaveNoteInput = typeof saveNoteSchema.Type;

export const removeNoteSchema = Schema.Struct({ topic: topicSchema });

export const noteSchema = Schema.Struct({
  topic: Schema.String,
  text: Schema.String,
});
