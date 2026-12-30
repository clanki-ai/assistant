import { chooseIcloudPart, icloudPartsQuery } from "@clanki/client/data/integrations";
import { useMutation, useQuery } from "@clanki/client/react";
import { icloudParts, type IcloudPartInfo } from "@clanki/client/synced-services";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { IcloudCalendars } from "#/components/settings/IcloudCalendars.tsx";
import { SettingsGroup } from "#/components/settings/SettingsGroup.tsx";
import { SwitchItem } from "#/components/settings/SwitchItem.tsx";

export function IcloudParts({ integrationId }: { integrationId: number }) {
  const { data: chosen, error } = useQuery(icloudPartsQuery(integrationId));
  return (
    <>
      <SettingsGroup
        title="What to import"
        description="Turning one off deletes it from Clanki, but not from iCloud."
        problem={<ErrorAlert title="Could not load what you import" error={error} />}
      >
        {icloudParts.map((info) => (
          <PartItem
            key={info.part}
            integrationId={integrationId}
            info={info}
            isOn={chosen?.[info.part]}
          />
        ))}
      </SettingsGroup>
      {chosen?.calendars ? <IcloudCalendars integrationId={integrationId} /> : null}
    </>
  );
}

function PartItem({
  integrationId,
  info: { part, title, description },
  isOn,
}: {
  integrationId: number;
  info: IcloudPartInfo;
  isOn: boolean | undefined;
}) {
  const choose = useMutation(chooseIcloudPart);
  return (
    <SwitchItem
      title={title}
      description={description}
      isOn={isOn}
      isChanging={choose.isPending}
      onChange={(isSynced) => choose.run({ id: integrationId, part, isSynced })}
    >
      <ErrorAlert title="Could not change this" error={choose.error} />
    </SwitchItem>
  );
}
