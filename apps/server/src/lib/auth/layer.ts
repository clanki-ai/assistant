import * as Layer from "effect/Layer";

import { FailureLimiter } from "./limiter.ts";
import { SessionEnds } from "./session-end.ts";

export const authLayer = Layer.merge(FailureLimiter.layer, SessionEnds.layer);
