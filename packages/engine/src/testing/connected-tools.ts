import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { ConnectedTools } from "../automations/connected-tools.ts";

export const nothingConnected = Layer.succeed(ConnectedTools, {
  describe: () => Effect.succeed(null),
  call: () => Effect.die(new Error("Nothing is connected")),
});
