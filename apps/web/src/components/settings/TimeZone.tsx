import { ChevronDown } from "lucide-react";
import { useRef, useState } from "react";

import { chooseTimeZone, timeZoneQuery } from "@clanki/client/data/time-zone";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

const AUTOMATIC = "Automatic";
const zones = [AUTOMATIC, ...new Set([...Intl.supportedValuesOf("timeZone"), "UTC"])];

const toLabel = (zone: string) => zone.replaceAll("_", " ");

export function TimeZone() {
  const { data: timeZone, error } = useQuery(timeZoneQuery());
  const choose = useMutation(chooseTimeZone);
  const [isOpen, setIsOpen] = useState(false);
  const search = useRef<HTMLInputElement>(null);

  return (
    <SettingsGroup
      title="Date and time"
      problem={
        <ErrorAlert
          title={timeZone ? "Could not refresh the time zone" : "Could not load the time zone"}
          error={error}
        />
      }
    >
      {timeZone ? (
        <Item>
          <ItemContent>
            <ItemTitle>Time zone</ItemTitle>
            <ItemDescription className="line-clamp-none">
              {timeZone.chosen === null
                ? `That of the computer that runs Clanki: ${toLabel(timeZone.automatic)}.`
                : "For your tasks, your calendar and the web pages that Clanki reads."}
            </ItemDescription>
            <ErrorAlert title="Could not change the time zone" error={choose.error} />
          </ItemContent>
          <ItemActions>
            <Popover open={isOpen} onOpenChange={setIsOpen}>
              <PopoverTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Time zone: ${toLabel(timeZone.chosen ?? AUTOMATIC)}`}
                  />
                }
              >
                {toLabel(timeZone.chosen ?? AUTOMATIC)}
                <ChevronDown className="size-3.5" aria-hidden />
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="flex max-h-80 w-72 flex-col"
                aria-label="Time zone"
                // A touch would open the keyboard over the list.
                initialFocus={(openedBy) => (openedBy === "touch" ? true : search.current)}
              >
                <Combobox
                  inline
                  open
                  autoHighlight
                  items={zones}
                  value={timeZone.chosen ?? AUTOMATIC}
                  itemToStringLabel={toLabel}
                  onValueChange={(zone) => {
                    if (zone) {
                      setIsOpen(false);
                      choose.run(zone === AUTOMATIC ? null : zone);
                    }
                  }}
                >
                  <ComboboxInput
                    ref={search}
                    aria-label="Search the time zones"
                    placeholder="Search a city…"
                  />
                  <ComboboxEmpty>No time zones found.</ComboboxEmpty>
                  <ComboboxList aria-label="Time zones">
                    {(zone: string) => (
                      <ComboboxItem key={zone} value={zone}>
                        <span className="truncate">{toLabel(zone)}</span>
                      </ComboboxItem>
                    )}
                  </ComboboxList>
                </Combobox>
              </PopoverContent>
            </Popover>
          </ItemActions>
        </Item>
      ) : null}
    </SettingsGroup>
  );
}
