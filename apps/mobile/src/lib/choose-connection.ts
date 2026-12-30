import { router } from "expo-router";

import { hasUnfinishedInput } from "#/lib/app-update.ts";
import { choose, confirm } from "#/lib/ask.ts";
import { getConnections, openConnection } from "#/lib/connections.ts";
import { getConnectionName } from "#/lib/server-name.ts";

const addAnother = () => router.push("/connect");

/** Lets the user open another connection of this phone, or add one. */
export function chooseConnection(): void {
  const [open, ...others] = getConnections().map(({ id, session }) => ({
    label: getConnectionName(session),
    value: () => openConnection(id),
  }));
  if (!open) {
    return;
  }
  const choices = [
    { label: `✓ ${open.label}`, value: null },
    ...others,
    { label: "Connect another…", value: addAnother },
  ];
  choose("Switch to", choices, (go) => {
    if (go && hasUnfinishedInput()) {
      confirm({
        title: "Leave this screen?",
        message: "You will lose what you wrote but did not send.",
        action: "Leave",
        onConfirm: go,
      });
    } else {
      go?.();
    }
  });
}
