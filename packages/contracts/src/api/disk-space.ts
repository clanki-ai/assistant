import * as Schema from "effect/Schema";

/** In bytes, of the disk that has the data of Clanki. */
export const diskSpaceSchema = Schema.Struct({
  free: Schema.Finite,
  total: Schema.Finite,
});
export type DiskSpace = typeof diskSpaceSchema.Type;
