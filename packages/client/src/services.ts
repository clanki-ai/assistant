import * as Layer from "effect/Layer";

import { makeCacheLayer } from "./cache.ts";
import { changesQuery } from "./data/changes.ts";
import type { Platform } from "./platform.ts";
import { sessionLayer } from "./session.ts";

export const makeServices = (platform: Layer.Layer<Platform>) =>
  makeCacheLayer(changesQuery()).pipe(
    Layer.provideMerge(sessionLayer),
    Layer.provideMerge(platform),
  );
