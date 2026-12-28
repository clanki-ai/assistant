import { useId, useState } from "react";

import { chooseIcloudCalendar, icloudCalendarsQuery } from "@clanki/client/data/integrations";
import { useMutation, useQuery } from "@clanki/client/react";
import type { IcloudCalendar } from "@clanki/contracts/integrations/icloud";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { Item, ItemActions, ItemContent, ItemTitle } from "@/components/ui/item";
import { Switch } from "@/components/ui/switch";

export function IcloudCalendars({ integrationId }: { integrationId: number }) {
  const { data: calendars, error } = useQuery(icloudCalendarsQuery(integrationId));
  return (
    <SettingsGroup
      title="Calendars"
      description="Turning one off deletes its events from Clanki, but not from iCloud."
      problem={<ErrorAlert title="Could not load your calendars" error={error} />}
      role="list"
    >
      {calendars?.map((calendar) => (
        <CalendarItem key={calendar.url} integrationId={integrationId} calendar={calendar} />
      ))}
    </SettingsGroup>
  );
}

function CalendarItem({
  integrationId,
  calendar: { url, name, isSynced },
}: {
  integrationId: number;
  calendar: IcloudCalendar;
}) {
  const id = useId();
  const [wanted, setWanted] = useState(isSynced);
  const choose = useMutation(chooseIcloudCalendar);
  return (
    <Item role="listitem">
      <ItemContent className="min-w-0">
        <ItemTitle className="break-words">
          <label htmlFor={id}>{name}</label>
        </ItemTitle>
      </ItemContent>
      <ItemActions>
        <Switch
          id={id}
          checked={choose.isPending ? wanted : isSynced}
          disabled={choose.isPending}
          onCheckedChange={(next) => {
            setWanted(next);
            choose.run({ id: integrationId, url, isSynced: next });
          }}
        />
      </ItemActions>
      <ErrorAlert title="Could not change this" error={choose.error} />
    </Item>
  );
}
