import { z } from "zod";

/** The vendor's program on this machine, for vendors that have one. */
const programSchema = z.object({ name: z.string(), version: z.string() });

const problemSchema = z.object({
  /** What is wrong and what to do about it, in words for the user. */
  message: z.string(),
  program: programSchema.optional(),
});

/** How a provider is doing on the machine that runs this, for every vendor. */
export const providerStatusSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("ready"),
    program: programSchema.optional(),
    /** The kind of login, in the vendor's own words. */
    login: z.string().optional(),
    /** Only what the vendor reports for display. */
    account: z.string().optional(),
    /** Can be text when it comes from JSON. */
    expiresAt: z.coerce.date().optional(),
  }),
  problemSchema.extend({ state: z.literal("signed-out") }),
  /** It cannot run here: its program is missing or not supported. */
  problemSchema.extend({ state: z.literal("unavailable") }),
  /** It did not answer in time, or something unexpected went wrong. */
  problemSchema.extend({ state: z.literal("unknown") }),
]);

export type ProviderStatus = z.infer<typeof providerStatusSchema>;
