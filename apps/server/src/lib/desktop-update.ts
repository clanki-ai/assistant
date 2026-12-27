import * as Effect from "effect/Effect";

import { getConfig } from "#/config/index.ts";
import {
  desktopUpdateReplySchema,
  type DesktopUpdate,
  type DesktopUpdateRequest,
} from "@clanki/contracts/api/desktop-update";

import { askDesktopApp, type DesktopAppError } from "./desktop-app.ts";

/** `install` stops this server, after the answer. Without a desktop app there is nothing to update. */
export const runDesktopUpdate = (
  action: DesktopUpdateRequest["action"],
): Effect.Effect<DesktopUpdate | null, DesktopAppError> =>
  getConfig().isDesktopApp
    ? askDesktopApp(
        desktopUpdateReplySchema,
        (id) => ({ type: "update", id, action }) satisfies DesktopUpdateRequest,
        "10 seconds",
      )
    : Effect.succeed(null);
