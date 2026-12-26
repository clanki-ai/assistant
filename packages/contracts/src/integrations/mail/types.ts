import { z } from "zod";

/** How much the first import takes. Kept in the settings of the integration. */
export const mailOptionsSchema = z.object({
  maxMessages: z.number().int().min(1).max(100_000).catch(50),
  /** As in the search box of Gmail. */
  query: z.string().trim().min(1).max(500).optional().catch(undefined),
});

export const connectMailboxSchema = z.object({
  type: z.literal("gmail"),
  address: z
    .string()
    .trim()
    .toLowerCase()
    .max(320)
    .pipe(z.email("Enter your full email address, such as ada@gmail.com.")),
  key: z.string().max(200),
  options: z
    .object({
      maxMessages: z.number().int().min(1).max(100_000).optional(),
      query: z.string().trim().min(1).max(500).optional(),
    })
    .optional(),
});

export type ConnectMailboxInput = z.infer<typeof connectMailboxSchema>;
