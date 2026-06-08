import { drizzle } from "drizzle-orm/d1";
import { env } from "cloudflare:workers";

import * as authSchema from "./auth-schema.ts";
import * as schema from "./schema.ts";

export function getDb() {
  return drizzle(env.primary, { schema: { ...schema, ...authSchema } });
}
