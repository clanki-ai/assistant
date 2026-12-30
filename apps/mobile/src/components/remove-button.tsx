import { Stack } from "expo-router";

import { confirm } from "#/lib/ask.ts";

type RemoveButtonProps = {
  /** What VoiceOver reads. */
  label: string;
  title: string;
  message: string;
  action: string;
  isRemoving: boolean;
  onRemove: () => void;
};

/** Takes away what the page is about. On every page in the top right, however long the page is. */
export function RemoveButton({
  label,
  title,
  message,
  action,
  isRemoving,
  onRemove,
}: RemoveButtonProps) {
  return (
    <Stack.Toolbar placement="right">
      <Stack.Toolbar.Button
        icon="trash"
        accessibilityLabel={label}
        disabled={isRemoving}
        onPress={() => confirm({ title, message, action, onConfirm: onRemove })}
      />
    </Stack.Toolbar>
  );
}
