import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronDown, Settings2 } from "lucide-react";

import {
  aiModelsQueryOptions,
  aiProvidersQueryOptions,
  chooseModel,
} from "#/lib/api/ai-provider.ts";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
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
  // Asking starts the program of every provider, so not each time that a chat opens.
  const { data: providers } = useQuery({
    ...aiProvidersQueryOptions,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
  if (!providers) {
    return null;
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
  provider: { name, displayName, models, status },
  onErrorChange,
}: {
  provider: ProviderInfo;
  onErrorChange: (error: Error | null) => void;
}) {
  const queryClient = useQueryClient();
  const choose = useMutation({
    mutationFn: (model: string) => chooseModel(name, { purpose: "chat", model }),
    onSuccess: (_, model) => {
      queryClient.setQueryData(aiProvidersQueryOptions.queryKey, (current) =>
        current?.map((provider) =>
          provider.name === name
            ? { ...provider, models: { ...provider.models, chat: model } }
            : provider,
        ),
      );
    },
    onMutate: () => onErrorChange(null),
    onError: onErrorChange,
  });

  const { data: available, error } = useQuery({
    ...aiModelsQueryOptions(name),
    enabled: status.state === "ready",
  });
  const chosen =
    (choose.isPending ? choose.variables : models.chat) ??
    available?.find(({ isDefault }) => isDefault)?.id;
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
          onValueChange={(model: string) => choose.mutate(model)}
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
        <DropdownMenuGroup>
          <DropdownMenuItem render={<Link to="." search={{ settings: "providers" }} />}>
            <Settings2 aria-hidden />
            Provider settings
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
