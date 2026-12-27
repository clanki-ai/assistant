import * as Layer from "effect/Layer";

import { Cache } from "./cache.ts";
import { changesQuery } from "./data/changes.ts";
import type { Platform } from "./platform.ts";
import { Session } from "./session.ts";

export const makeServices = (platform: Layer.Layer<Platform>) =>
  Cache.layer(changesQuery()).pipe(Layer.provideMerge(Session.layer), Layer.provideMerge(platform));
