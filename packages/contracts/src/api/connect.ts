import * as Schema from "effect/Schema";

import { strictStruct } from "../schema.ts";

export const connectStateSchema = Schema.Struct({
  isOn: Schema.Boolean,
  /** Whether the server can be reached through the relay now. */
  isConnected: Schema.Boolean,
});

export const switchConnectSchema = strictStruct({ isOn: Schema.Boolean });
