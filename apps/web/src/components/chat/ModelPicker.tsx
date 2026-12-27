import { Link } from "@tanstack/react-router";
import { ChevronDown, Settings2 } from "lucide-react";

import {
  chooseModel,
  getChosenModel,
  modelsQuery,
  providersQuery,
} from "@clanki/client/data/ai-provider";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type ModelPickerProps = {
  /** The provider that a saved chat stays with. The one in use when left out. */
  providerName?: string | undefined;
  onErrorChange: (error: Error | null) => void;
};

/** Chooses the model for the next messages, in every chat with this provider. */
export function ModelPicker({ providerName, onErrorChange }: ModelPickerProps) {
  const { data: providers, error } = useQuery(providersQuery());
  if (!providers) {
    return <ErrorAlert title="Could not load the AI providers" error={error} />;
  }

  const provider = providers.find(({ name, isChosen }) =>
    providerName ? name === providerName : isChosen,
  );
  return provider ? (
    <ModelMenu provider={provider} onErrorChange={onErrorChange} />
  ) : (
    <Link
      to="."
      search={{ settings: "providers" }}
      className={buttonVariants({ variant: "ghost", className: "text-muted-foreground" })}
    >
      Choose a provider
    </Link>
  );
}

function ModelMenu({
  provider,
  onErrorChange,
}: {
  provider: ProviderInfo;
  onErrorChange: (error: Error | null) => void;
}) {
  const { name, displayName, status } = provider;
  const choose = useMutation(chooseModel);
  const { data: available, error } = useQuery(status.state === "ready" ? modelsQuery(name) : null);
  const chosen = getChosenModel(provider, "chat", available);
  const chosenModel = available?.find(({ id }) => id === chosen);
  const label = chosenModel?.name ?? chosen ?? displayName;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            className="min-w-0 shrink text-muted-foreground"
            aria-label={`Model: ${label}`}
            title="Choose a model"
          />
        }
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="size-3.5" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuRadioGroup
          value={chosen ?? null}
          onValueChange={(model: string) => {
            onErrorChange(null);
            choose.run({ provider: name, purpose: "chat", model }, { onError: onErrorChange });
          }}
        >
          <DropdownMenuLabel>{displayName}</DropdownMenuLabel>
          {/* Keeps a choice visible that the provider no longer offers, or did not tell yet. */}
          {chosen !== undefined && !chosenModel ? (
            <DropdownMenuRadioItem value={chosen} closeOnClick>
              {chosen}
            </DropdownMenuRadioItem>
          ) : null}
          {available?.map(({ id, name: modelName }) => (
            <DropdownMenuRadioItem key={id} value={id} closeOnClick>
              {modelName}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {available ? null : (
          <p className="m-0 px-2 py-1.5 text-xs text-muted-foreground">
            {status.state === "ready" ? (error?.message ?? "Loading models…") : status.message}
          </p>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link to="." search={{ settings: "providers" }} />}>
          <Settings2 aria-hidden />
          Provider settings
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
