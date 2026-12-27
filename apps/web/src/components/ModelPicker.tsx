import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import {
  findModelId,
  getOfferedProviders,
  modelsQuery,
  providersQuery,
} from "@clanki/client/data/ai-provider";
import { useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type ModelPickerProps = {
  label: string;
  value: ModelChoice | null;
  isProviderFixed?: boolean;
  variant?: "ghost" | "outline";
  /** At the end of the menu. */
  children?: ReactNode;
  onChoose: (choice: { provider: string; model: string }) => void;
};

export function ModelPicker({
  label,
  value,
  isProviderFixed = false,
  variant = "ghost",
  children,
  onChoose,
}: ModelPickerProps) {
  const { data: providers, error } = useQuery(providersQuery());
  const chosen = providers?.find(({ name }) => name === value?.provider);
  const { data: available } = useQuery(
    chosen?.status.state === "ready" ? modelsQuery(chosen.name) : null,
  );
  if (!providers) {
    return <ErrorAlert title="Could not load the AI providers" error={error} />;
  }

  const offered = getOfferedProviders(providers, value, { isProviderFixed });
  const className = "min-w-0 shrink text-muted-foreground";
  if (offered.length === 0) {
    return (
      <Link
        to="."
        search={{ settings: "providers" }}
        className={buttonVariants({ variant, className })}
      >
        Sign in to a provider
      </Link>
    );
  }

  const id = value ? findModelId(value, available) : undefined;
  const name =
    available?.find((model) => model.id === id)?.name ??
    id ??
    chosen?.displayName ??
    "Choose a model";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant={variant}
            className={className}
            aria-label={`${label}: ${name}`}
            title="Choose a model"
          />
        }
      >
        <span className="truncate">{name}</span>
        <ChevronDown className="size-3.5" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {offered.map((provider) => (
          <ProviderModels
            key={provider.name}
            provider={provider}
            value={value?.provider === provider.name ? value : null}
            onChoose={(model) => onChoose({ provider: provider.name, model })}
          />
        ))}
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ProviderModels({
  provider: { name, displayName, status },
  value,
  onChoose,
}: {
  provider: ProviderInfo;
  value: ModelChoice | null;
  onChoose: (model: string) => void;
}) {
  const { data: available, error } = useQuery(status.state === "ready" ? modelsQuery(name) : null);
  const chosen = value ? findModelId(value, available) : undefined;

  return (
    <DropdownMenuRadioGroup value={chosen ?? null} onValueChange={onChoose}>
      <DropdownMenuLabel>{displayName}</DropdownMenuLabel>
      {chosen !== undefined && !available?.some(({ id }) => id === chosen) ? (
        <DropdownMenuRadioItem value={chosen} closeOnClick>
          {chosen}
        </DropdownMenuRadioItem>
      ) : null}
      {available?.map(({ id, name: modelName }) => (
        <DropdownMenuRadioItem key={id} value={id} closeOnClick>
          {modelName}
        </DropdownMenuRadioItem>
      ))}
      {available ? null : (
        <p className="m-0 px-2 py-1.5 text-xs text-muted-foreground">
          {status.state === "ready" ? (error?.message ?? "Loading models…") : status.message}
        </p>
      )}
    </DropdownMenuRadioGroup>
  );
}
