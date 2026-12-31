import { ChevronDown } from "lucide-react";
import { useRef, useState } from "react";

import {
  chooseTimeZone,
  describeTimeZone,
  getTimeZoneLabel,
  timeZoneChoicesQuery,
  timeZoneQuery,
} from "@clanki/client/data/time-zone";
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

/** The list needs a text for each choice. */
const AUTOMATIC = "automatic";

const toLabel = (zone: string) => getTimeZoneLabel(zone === AUTOMATIC ? null : zone);

export function TimeZone() {
  const { data: timeZone, error } = useQuery(timeZoneQuery());
  const { data: choices, error: choicesError } = useQuery(timeZoneChoicesQuery());
  const choose = useMutation(chooseTimeZone);
  const [isOpen, setIsOpen] = useState(false);
  const search = useRef<HTMLInputElement>(null);

  return (
    <SettingsGroup
      title="Date and time"
      problem={
        <ErrorAlert
          title={
            timeZone && choices ? "Could not refresh the time zone" : "Could not load the time zone"
          }
          error={error ?? choicesError}
        />
      }
    >
      {timeZone && choices ? (
        <Item>
          <ItemContent>
            <ItemTitle>Time zone</ItemTitle>
            <ItemDescription className="line-clamp-none">
              {describeTimeZone(timeZone)}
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
                    aria-label={`Time zone: ${getTimeZoneLabel(timeZone.chosen)}`}
                  />
                }
              >
                {getTimeZoneLabel(timeZone.chosen)}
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
                  items={[AUTOMATIC, ...choices]}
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
