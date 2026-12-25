import { z } from "zod";

export const routeAuthUserSchema = z.object({
  name: z.string(),
  email: z.string(),
  image: z.union([z.string(), z.null()]).optional(),
});

export const routeAuthContextSchema = z.object({
  user: routeAuthUserSchema.optional(),
});

export type RouteAuthUser = z.infer<typeof routeAuthUserSchema>;
