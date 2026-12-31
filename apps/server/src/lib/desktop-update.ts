import * as Effect from "effect/Effect";

import { getConfig } from "#/config/index.ts";
import { loadSettings, updateSettings } from "#/config/settings.ts";
import {
  desktopUpdateReplySchema,
  type DesktopUpdate,
  type DesktopUpdateRequest,
} from "@clanki/contracts/api/desktop-update";

import { askParent, type ParentError, tellParent } from "./parent.ts";

const ask = (action: DesktopUpdateRequest["action"]) =>
  askParent(
    desktopUpdateReplySchema,
    (id) => ({ type: "update", id, action }) satisfies DesktopUpdateRequest,
    "10 seconds",
  );

/** `install` stops this server, after the answer. Only an installed Clanki has updates. */
export const runDesktopUpdate = Effect.fnUntraced(function* (
  action: DesktopUpdateRequest["action"],
): Effect.fn.Return<DesktopUpdate | null, ParentError> {
  if (!getConfig().isInstalled) {
    return null;
  }
  const state = yield* ask(action);
  const { updates } = yield* loadSettings;
  return { ...state, isAutomatic: updates.isAutomatic ?? true };
});

export const lookForUpdate = Effect.suspend(() => {
  tellParent({ type: "look-for-update" });
  return runDesktopUpdate("check");
});

export const switchAutomaticUpdates = (isAutomatic: boolean) =>
  updateSettings((settings) => ({
    ...settings,
    updates: { isAutomatic: isAutomatic ? null : false },
  })).pipe(Effect.andThen(runDesktopUpdate("check")));
