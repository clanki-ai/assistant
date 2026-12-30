import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator } from "react-native";

import { getSyncedStatus, getSyncProblem } from "@clanki/client/connections";
import { entitiesQuery } from "@clanki/client/data/entities";
import {
  chooseIcloudCalendar,
  chooseIcloudPart,
  disconnectIntegration,
  icloudCalendarsQuery,
  icloudPartsQuery,
  integrationsQuery,
  syncIntegration,
} from "@clanki/client/data/integrations";
import { useMutation } from "@clanki/client/react";
import {
  type IcloudPartInfo,
  icloudParts,
  syncedServices,
  type SyncedServiceInfo,
} from "@clanki/client/synced-services";
import { toReadableName } from "@clanki/contracts/names";
import type { IcloudCalendar } from "@clanki/contracts/integrations/icloud";
import type { IntegrationRecord } from "@clanki/contracts/integrations/types";
import { AppPasswordForm } from "#/components/app-password-form.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { RemoveButton } from "#/components/remove-button.tsx";
import { ActionRow, InfoRow, RowGroup, Section, SwitchRow } from "#/components/section.tsx";
import { formatTimeAlone } from "@clanki/client/format-time";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function SyncedServiceScreen() {
  const { type } = useLocalSearchParams<{ type: string }>();
  const { data: integrations, error, reload, isReloading } = useScreenQuery(integrationsQuery());
  const service = syncedServices.find((candidate) => candidate.type === type);
  if (!service) {
    return null;
  }
  const integration = integrations?.find((candidate) => candidate.type === type);

  return (
    <Page hasTextField>
      <Stack.Screen options={{ title: service.name }} />
      <LoadError
        title={
          integrations ? `Could not refresh ${service.name}` : `Could not load ${service.name}`
        }
        error={error}
        isRetrying={isReloading}
        onRetry={reload}
      />
      {!integrations && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
      {integrations ? <BodyText isMuted>{service.description}</BodyText> : null}
      {integration && getSyncedStatus(integration) ? (
        <ConnectedService service={service} integration={integration} />
      ) : integrations ? (
        <AppPasswordForm service={service} knownAddress={null} />
      ) : null}
    </Page>
  );
}

type ConnectedServiceProps = { service: SyncedServiceInfo; integration: IntegrationRecord };

function ConnectedService({ service, integration }: ConnectedServiceProps) {
  const { name, vendor, password, content } = service;
  const { id, type, address, status, lastSyncAt, failedMessages } = integration;
  const router = useRouter();
  const sync = useMutation(syncIntegration);
  const disconnect = useMutation(disconnectIntegration);
  const { data: entities, error: entitiesError } = useScreenQuery(entitiesQuery());
  const tables = entities?.filter(
    ({ managedBy }) => managedBy !== null && service.tables.includes(managedBy),
  );
  const problem = getSyncProblem(integration, sync.error);
  const isSyncing = sync.isPending || status === "syncing";

  return (
    <>
      <RemoveButton
        label={`Disconnect ${name}`}
        title={`Disconnect ${name}?`}
        message={`${service.afterDisconnect} The ${password.name} keeps working until you delete it at ${vendor}.`}
        action="Disconnect"
        isRemoving={disconnect.isPending}
        onRemove={() => disconnect.run(id)}
      />
      <ErrorAlert title={`Could not disconnect ${name}`} error={disconnect.error} />
      {problem?.type === "note" ? (
        <BodyText>{problem.text}</BodyText>
      ) : (
        <ErrorAlert title={`Could not check for new ${content}`} error={problem?.error} />
      )}
      <RowGroup>
        <InfoRow title={service.accountLabel} detail={address ?? undefined} />
        <InfoRow
          title="Last checked"
          detail={lastSyncAt ? formatTimeAlone(lastSyncAt) : `Importing your ${content}…`}
        />
        {failedMessages > 0 ? (
          <InfoRow
            title={
              failedMessages === 1
                ? "1 message could not be read"
                : `${failedMessages} messages could not be read`
            }
          />
        ) : null}
        {tables?.map((table) => (
          <ActionRow
            key={table.name}
            isLink
            title="Data"
            value={toReadableName(table.name)}
            onPress={() =>
              router.push({ pathname: "/entities/[entity]", params: { entity: table.name } })
            }
          />
        ))}
        <ActionRow
          title={
            isSyncing ? "Checking…" : status === "error" ? "Try again" : `Check for new ${content}`
          }
          isDisabled={isSyncing}
          onPress={() => sync.run(id)}
        />
      </RowGroup>
      <ErrorAlert title={`Could not find the table with your ${content}`} error={entitiesError} />
      {status === "error" ? (
        <Section title={`Enter a new ${password.name}`}>
          <AppPasswordForm service={service} knownAddress={address} />
        </Section>
      ) : null}
      {type === "icloud" ? <Parts integrationId={id} /> : null}
    </>
  );
}

function Parts({ integrationId }: { integrationId: number }) {
  const {
    data: chosen,
    error,
    reload,
    isReloading,
  } = useScreenQuery(icloudPartsQuery(integrationId));
  return (
    <>
      <Section title="What to import">
        <LoadError
          title="Could not load what you import"
          error={error}
          isRetrying={isReloading}
          onRetry={reload}
        />
        {!chosen && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
        {chosen ? (
          <RowGroup>
            {icloudParts.map((info) => (
              <PartRow
                key={info.part}
                integrationId={integrationId}
                info={info}
                isOn={chosen[info.part]}
              />
            ))}
          </RowGroup>
        ) : null}
        <BodyText isMuted>Turning one off deletes it from Clanki, but not from iCloud.</BodyText>
      </Section>
      {chosen?.calendars ? <Calendars integrationId={integrationId} /> : null}
    </>
  );
}

function PartRow({
  integrationId,
  info: { part, title, description },
  isOn,
}: {
  integrationId: number;
  info: IcloudPartInfo;
  isOn: boolean;
}) {
  const change = useMutation(chooseIcloudPart);
  return (
    <SwitchRow
      title={title}
      detail={description}
      isOn={isOn}
      isChanging={change.isPending}
      onChange={(isSynced) => change.run({ id: integrationId, part, isSynced })}
    >
      <ErrorAlert title="Could not change this" error={change.error} />
    </SwitchRow>
  );
}

function Calendars({ integrationId }: { integrationId: number }) {
  const {
    data: calendars,
    error,
    reload,
    isReloading,
  } = useScreenQuery(icloudCalendarsQuery(integrationId));
  return (
    <Section title="Calendars">
      <LoadError
        title="Could not load your calendars"
        error={error}
        isRetrying={isReloading}
        onRetry={reload}
      />
      {!calendars && !error ? (
        <ActivityIndicator accessibilityLabel="Loading your calendars" />
      ) : null}
      {calendars && calendars.length > 0 ? (
        <RowGroup>
          {calendars.map((calendar) => (
            <CalendarRow key={calendar.url} integrationId={integrationId} calendar={calendar} />
          ))}
        </RowGroup>
      ) : null}
      <BodyText isMuted>
        Turning one off deletes its events from Clanki, but not from iCloud.
      </BodyText>
    </Section>
  );
}

function CalendarRow({
  integrationId,
  calendar: { url, name, isSynced },
}: {
  integrationId: number;
  calendar: IcloudCalendar;
}) {
  const change = useMutation(chooseIcloudCalendar);
  return (
    <SwitchRow
      title={name}
      isOn={isSynced}
      isChanging={change.isPending}
      onChange={(next) => change.run({ id: integrationId, url, isSynced: next })}
    >
      <ErrorAlert title="Could not change this" error={change.error} />
    </SwitchRow>
  );
}
