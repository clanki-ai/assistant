import * as Effect from "effect/Effect";

import { getConfig } from "#/config/index.ts";
import {
  desktopUpdateReplySchema,
  type DesktopUpdate,
  type DesktopUpdateRequest,
} from "@clanki/contracts/api/desktop-update";

import { askParent, type ParentError, tellParent } from "./parent.ts";

/** `install` stops this server, after the answer. Only an installed Clanki has updates. */
export const runDesktopUpdate = (
  action: DesktopUpdateRequest["action"],
): Effect.Effect<DesktopUpdate | null, ParentError> =>
  getConfig().hasUpdates
    ? askParent(
        desktopUpdateReplySchema,
        (id) => ({ type: "update", id, action }) satisfies DesktopUpdateRequest,
        "10 seconds",
      )
    : Effect.succeed(null);

export const lookForUpdate = Effect.suspend(() => {
  tellParent({ type: "look-for-update" });
  return runDesktopUpdate("check");
});
