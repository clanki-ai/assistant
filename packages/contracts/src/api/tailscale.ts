import { z } from "zod";

/** Why the phone cannot reach this computer through Tailscale. The page has the words. */
const tailscaleProblemSchema = z.enum([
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
export type TailscaleProblem = z.infer<typeof tailscaleProblemSchema>;

export const tailscaleStateSchema = z.object({
  isOn: z.boolean(),
  /** Where phones find this computer, once that works. */
  address: z.string().nullable(),
  problem: tailscaleProblemSchema.nullable(),
});
export type TailscaleState = z.infer<typeof tailscaleStateSchema>;

export const switchTailscaleSchema = z.strictObject({ isOn: z.boolean() });

/**
 * What the server asks the desktop app, over the channel between their processes. It has no address,
 * port or program: the desktop app decides those itself.
 */
export const tailscaleRequestSchema = z.strictObject({
  type: z.literal("tailscale"),
  id: z.number().int(),
  action: z.enum(["check", "on", "off"]),
});
export type TailscaleRequest = z.infer<typeof tailscaleRequestSchema>;

export const tailscaleReplySchema = z.object({
  type: z.literal("tailscale"),
  id: z.number().int(),
  state: tailscaleStateSchema,
});
export type TailscaleReply = z.infer<typeof tailscaleReplySchema>;
