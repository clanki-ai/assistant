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

/** Has no address, port or program, because the desktop app decides those itself. */
export const tailscaleRequestSchema = strictStruct({
  type: Schema.Literal("tailscale"),
  id: Schema.Int,
  action: Schema.Literals(["check", "on", "off"]),
});
export type TailscaleRequest = typeof tailscaleRequestSchema.Type;

export const tailscaleReplySchema = Schema.Struct({
  type: Schema.Literal("tailscale"),
  id: Schema.Int,
  state: tailscaleStateSchema,
});
export type TailscaleReply = typeof tailscaleReplySchema.Type;
