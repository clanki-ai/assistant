import * as Layer from "effect/Layer";

import { Cache } from "./cache.ts";
import type { Platform } from "./platform.ts";
import { Session } from "./session.ts";

/** Everything that queries and writes can ask for. */
export const makeServices = (platform: Layer.Layer<Platform>) =>
  Cache.layer.pipe(Layer.provideMerge(Session.layer), Layer.provideMerge(platform));
