import * as Schema from "effect/Schema";

import { strictStruct } from "../schema.ts";

export const connectStateSchema = Schema.Struct({
  isOn: Schema.Boolean,
  /** Whether the server can be reached through the relay now. */
  isConnected: Schema.Boolean,
  /** Null while it is not known, and for a relay that requires none. */
  account: Schema.NullOr(Schema.Literals(["missing", "connected"])),
  /** Waits until someone confirms it in a browser. */
  signIn: Schema.NullOr(Schema.Struct({ url: Schema.String, code: Schema.String })),
});

export const switchConnectSchema = strictStruct({ isOn: Schema.Boolean });
