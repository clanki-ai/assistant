import * as Schema from "effect/Schema";

import { strictStruct } from "../schema.ts";

const tailscaleProblemSchema = Schema.Literals([
  "not-installed",
  "signed-out",
  "stopped",
  "https-off",
  "port-taken",
  "public",
  "not-permitted",
  "left-behind",
  "failed",
]);
export type TailscaleProblem = typeof tailscaleProblemSchema.Type;

export const tailscaleStateSchema = Schema.Struct({
  isOn: Schema.Boolean,
  address: Schema.NullOr(Schema.String),
  problem: Schema.NullOr(tailscaleProblemSchema),
});
export type TailscaleState = typeof tailscaleStateSchema.Type;

export const switchTailscaleSchema = strictStruct({ isOn: Schema.Boolean });
