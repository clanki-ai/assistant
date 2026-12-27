import { Link } from "@tanstack/react-router";
import { Settings2 } from "lucide-react";

import { aiSettingsQuery } from "@clanki/client/data/ai-provider";
import { useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ModelPicker } from "#/components/ModelPicker.tsx";
import type { Chat } from "@clanki/contracts/chats/types";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";

function SettingsItem() {
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuItem render={<Link to="." search={{ settings: "providers" }} />}>
        <Settings2 aria-hidden />
        Model settings
      </DropdownMenuItem>
    </>
  );
}

export function ChatModelPicker({
  chat: { provider, model },
  onChoose,
}: {
  chat: Chat;
  onChoose: (model: string) => void;
}) {
  return (
    <ModelPicker
      label="Model"
      value={{ provider, model }}
      isProviderFixed
      onChoose={(choice) => onChoose(choice.model)}
    >
      <SettingsItem />
    </ModelPicker>
  );
}

export function NewChatModelPicker({
  choice,
  onChoose,
}: {
  choice: ModelChoice | null;
  onChoose: (choice: ModelChoice) => void;
}) {
  const { data: settings, error } = useQuery(aiSettingsQuery());
  if (!settings) {
    return <ErrorAlert title="Could not load the model for new chats" error={error} />;
  }
  return (
    <ModelPicker label="Model" value={choice ?? settings.chat} onChoose={onChoose}>
      <SettingsItem />
    </ModelPicker>
  );
}
