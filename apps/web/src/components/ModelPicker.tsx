import { Tabs } from "@base-ui/react/tabs";
import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { type ReactNode, type RefObject, useRef, useState } from "react";

import {
  findModelId,
  getOfferedProviders,
  modelsQuery,
  providersQuery,
} from "@clanki/client/data/ai-provider";
import { useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { ProviderIcon } from "#/components/ProviderIcon.tsx";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type ModelPickerProps = {
  label: string;
  value: ModelChoice | null;
  isProviderFixed?: boolean;
  variant?: "ghost" | "outline";
  /** Below the models. */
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
  const [isOpen, setIsOpen] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const { data: providers, error } = useQuery(providersQuery());
  const chosen = providers?.find(({ name }) => name === value?.provider);
  const { data: available } = useQuery(
    chosen?.status.state === "ready" ? modelsQuery(chosen.name) : null,
  );
  if (!providers) {
    return <ErrorAlert title="Could not load the AI" error={error} />;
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
        Sign in to an AI
      </Link>
    );
  }

  const id = value ? findModelId(value, available) : undefined;
  const name =
    available?.find((model) => model.id === id)?.name ??
    id ??
    chosen?.displayName ??
    "Choose a model";
  const [first] = offered;
  const hasRail = offered.length > 1;
  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger
        render={
          <Button
            variant={variant}
            className={className}
            aria-label={`${label}: ${name}`}
            title="Choose a model"
          />
        }
      >
        {chosen ? <ProviderIcon provider={chosen.name} /> : null}
        <span className="truncate">{name}</span>
        <ChevronDown className="size-3.5" aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className={hasRail ? "w-88" : "w-72"}
        aria-label={label}
        // A touch would open the keyboard over the models.
        initialFocus={(openedBy) => (openedBy === "touch" ? true : search.current)}
      >
        <Tabs.Root
          orientation="vertical"
          defaultValue={chosen?.name ?? first?.name}
          className={cn("flex min-h-0", hasRail ? "h-80" : "max-h-80")}
        >
          {hasRail ? (
            <Tabs.List
              aria-label="AI"
              className="flex shrink-0 flex-col gap-1 overflow-y-auto border-r border-border/50 p-1.5"
            >
              {offered.map((provider) => (
                <Tabs.Tab
                  key={provider.name}
                  value={provider.name}
                  aria-label={provider.displayName}
                  title={provider.displayName}
                  className="flex size-9 shrink-0 items-center justify-center rounded-xl outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset data-active:bg-secondary data-active:hover:bg-secondary pointer-coarse:size-11"
                >
                  <ProviderIcon provider={provider.name} className="size-5" />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          ) : null}
          {offered.map((provider) => (
            <Tabs.Panel
              key={provider.name}
              value={provider.name}
              tabIndex={-1}
              className="flex min-w-0 flex-1 flex-col outline-none"
            >
              <ProviderModels
                provider={provider}
                value={value?.provider === provider.name ? value : null}
                search={search}
                onChoose={(model) => {
                  setIsOpen(false);
                  onChoose({ provider: provider.name, model });
                }}
              />
            </Tabs.Panel>
          ))}
        </Tabs.Root>
        <div className="border-t border-border/50 p-1 empty:hidden">{children}</div>
      </PopoverContent>
    </Popover>
  );
}

/** Unlike `scrollIntoView`, this leaves the page behind the picker where it is. */
function scrollToItem(item: HTMLElement | null) {
  const list = item?.parentElement;
  if (list) {
    list.scrollTop = item.offsetTop - (list.clientHeight - item.offsetHeight) / 2;
  }
}

function ProviderModels({
  provider: { name, displayName, status },
  value,
  search,
  onChoose,
}: {
  provider: ProviderInfo;
  value: ModelChoice | null;
  search: RefObject<HTMLInputElement | null>;
  onChoose: (model: string) => void;
}) {
  const isReady = status.state === "ready";
  const { data: available, error } = useQuery(isReady ? modelsQuery(name) : null);
  const [query, setQuery] = useState("");
  const chosen = value ? findModelId(value, available) : undefined;
  const isListed = available?.some(({ id }) => id === chosen) ?? false;
  const models = [
    ...(chosen !== undefined && !isListed ? [{ id: chosen, name: chosen }] : []),
    ...(available ?? []),
  ];

  return (
    <Combobox
      inline
      open
      autoHighlight
      items={models}
      value={models.find(({ id }) => id === chosen) ?? null}
      itemToStringLabel={(model) => model.name}
      isItemEqualToValue={(model, other) => model.id === other.id}
      inputValue={query}
      onInputValueChange={setQuery}
      onValueChange={(model) => {
        if (model) {
          onChoose(model.id);
        }
      }}
    >
      <ComboboxInput
        ref={search}
        aria-label={`Search the models of ${displayName}`}
        placeholder="Search models…"
      />
      {available ? <ComboboxEmpty>No models found.</ComboboxEmpty> : null}
      <ComboboxList aria-label={`Models of ${displayName}`}>
        {(model: (typeof models)[number]) => (
          <ComboboxItem
            key={model.id}
            ref={model.id === chosen ? scrollToItem : undefined}
            value={model}
          >
            <span className="truncate">{model.name}</span>
          </ComboboxItem>
        )}
      </ComboboxList>
      {available ? null : error ? (
        <div className="p-2">
          <ErrorAlert title={`Could not load the models of ${displayName}`} error={error} />
        </div>
      ) : (
        <p className="m-0 px-3 py-2.5 text-muted-foreground">
          {isReady ? "Loading models…" : status.message}
        </p>
      )}
    </Combobox>
  );
}
