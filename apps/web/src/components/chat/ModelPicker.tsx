import { Link } from "@tanstack/react-router";
import { Settings2 } from "lucide-react";

import { aiSettingsQuery } from "@clanki/client/data/ai-provider";
import { useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ModelPicker } from "#/components/ModelPicker.tsx";
import type { Chat } from "@clanki/contracts/chats/types";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { buttonVariants } from "@/components/ui/button";

function SettingsLink() {
  return (
    <Link
      to="."
      search={{ settings: "providers" }}
      className={buttonVariants({ variant: "ghost", className: "w-full justify-start" })}
    >
      <Settings2 aria-hidden />
      Model settings
    </Link>
  );
}

export function ChatModelPicker({
  chat: { provider, model, parentId },
  onChoose,
}: {
  chat: Chat;
  onChoose: (choice: { provider: string; model: string }) => void;
}) {
  return (
    <ModelPicker
      label="Model"
      value={{ provider, model }}
      isProviderFixed={parentId !== null}
      onChoose={onChoose}
    >
      <SettingsLink />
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
    return <ErrorAlert title="Could not load the model" error={error} />;
  }
  return (
    <ModelPicker label="Model" value={choice ?? settings.chat} onChoose={onChoose}>
      <SettingsLink />
    </ModelPicker>
  );
}
