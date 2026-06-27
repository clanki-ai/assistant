import { drizzle } from "drizzle-orm/d1";
import { env } from "cloudflare:workers";

import { isLocalD1BindingMeta } from "./local-binding.ts";
import * as authSchema from "./auth-schema.ts";
import * as schema from "./schema.ts";

export function getDb() {
  return drizzle(env.primary, { schema: { ...schema, ...authSchema } });
}

/** True when `getDb()` reads from the local D1 simulation, not a remote proxy. */
export function isLocalD1Binding() {
  return isLocalD1BindingMeta(env.primary);
}
