import { getRouteApi } from "@tanstack/react-router";
import { KeyRound } from "lucide-react";
import { type ReactNode, useState } from "react";

import { sendMessage } from "@clanki/client/data/chats";
import { mcpServersQuery } from "@clanki/client/data/mcp-servers";
import { useMutation, useQuery } from "@clanki/client/react";
import {
  getContinueMessage,
  getServerOffer,
  isOver,
  type ServerOffer,
} from "@clanki/client/server-offer";
import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import type { McpCatalogEntry } from "@clanki/contracts/integrations/mcp-catalog";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { McpAccess } from "#/components/settings/McpAccess.tsx";
import { McpConnectEntry } from "#/components/settings/McpConnectEntry.tsx";
import { McpConnectForm } from "#/components/settings/McpConnectForm.tsx";
import { StatusBadge } from "#/components/settings/McpServer.tsx";
import { McpSignInSteps } from "#/components/settings/McpSignInSteps.tsx";
import { ServiceIcon } from "#/components/settings/ServiceIcon.tsx";
import { useMcpConnect, useMcpSignInAgain } from "#/lib/mcp-sign-in.ts";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const route = getRouteApi("/_authenticated");

type ServerOfferCardProps = {
  chatId: string;
  offered: string;
  /** Whether nothing came after the answer with this card. */
  isLatest: boolean;
  isAnswering: boolean;
};

export function ServerOfferCard({ chatId, offered, isLatest, isAnswering }: ServerOfferCardProps) {
  const { data: servers, error } = useQuery(mcpServersQuery());
  /** Only a custom server needs this, because nothing else says which one the user added here. */
  const [addedId, setAddedId] = useState<string | null>(null);
  const offer = servers && getServerOffer(addedId ?? offered, servers);
  if (isOver(offered, isLatest) && addedId === null) {
    return null;
  }

  return (
    <Card className="my-0.75 w-full gap-3 rounded-2xl [--card-spacing:--spacing(3.5)] md:max-w-[90%]">
      <CardContent className="flex flex-col gap-3">
        {offer ? (
          <Offer
            offer={offer}
            chatId={chatId}
            canContinue={isLatest && !isAnswering}
            onAdded={({ id }) => setAddedId(id)}
          />
        ) : error ? null : (
          <Note>Loading…</Note>
        )}
        <ErrorAlert
          title={servers ? "Could not refresh the connections" : "Could not load the connections"}
          error={error}
        />
      </CardContent>
    </Card>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="m-0 text-sm text-muted-foreground">{children}</p>;
}

function Offer({
  offer,
  chatId,
  canContinue,
  onAdded,
}: {
  offer: ServerOffer;
  chatId: string;
  canContinue: boolean;
  onAdded: (server: McpServerRecord) => void;
}) {
  const { session } = route.useRouteContext();
  const canConnect = session.kind !== "browser";
  switch (offer.type) {
    case "added":
      return (
        <AddedServer
          server={offer.server}
          chatId={chatId}
          canSignIn={canConnect}
          canContinue={canContinue}
        />
      );
    case "available":
      return canConnect ? (
        <AvailableServer entry={offer.entry} />
      ) : (
        <>
          <ServerTitle
            catalogId={offer.entry.id}
            name={offer.entry.name}
            description={offer.entry.description}
          />
          <Note>To connect it, open the Clanki app on your computer or phone.</Note>
        </>
      );
    case "custom":
      return canConnect ? (
        <McpConnectForm onConnected={onAdded} />
      ) : (
        <Note>
          To connect an MCP server of your own, open the Clanki app on your computer or phone.
        </Note>
      );
    default:
      return <Note>This service is not connected any more.</Note>;
  }
}

const doNothing = () => {};

function AvailableServer({ entry }: { entry: McpCatalogEntry }) {
  // The list of servers tells the card that it is connected.
  return <McpConnectEntry entry={entry} connect={useMcpConnect(doNothing)} />;
}

function ServerTitle({
  catalogId,
  name,
  description,
  badge,
}: {
  catalogId: string | null;
  name: string;
  description: string;
  badge?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 text-sm">
      <ServiceIcon id={catalogId} name={name} />
      <div className="min-w-0 flex-1">
        <h3 className="flex items-center gap-2 font-heading text-base font-medium">
          <span className="truncate" title={name}>
            {name}
          </span>
          {badge}
        </h3>
        <p className="m-0 truncate text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}

function AddedServer({
  server,
  chatId,
  canSignIn,
  canContinue,
}: {
  server: McpServerRecord;
  chatId: string;
  canSignIn: boolean;
  canContinue: boolean;
}) {
  const { id, catalogId, name, host, status, lastError } = server;
  const signIn = useMcpSignInAgain(id);
  const send = useMutation(sendMessage);
  const isConnected = status === "connected";

  return (
    <div className="flex flex-col items-start gap-3" role="group" aria-label={name}>
      <ServerTitle
        catalogId={catalogId}
        name={name}
        description={host}
        badge={<StatusBadge status={status} />}
      />
      <McpAccess server={server} />
      {isConnected && canContinue ? (
        <Button
          size="sm"
          disabled={send.isPending}
          onClick={() => send.run({ chatId, message: getContinueMessage(server) })}
        >
          Continue
        </Button>
      ) : null}
      <ErrorAlert title="Could not send the message" error={send.error} />
      {isConnected ? null : signIn.page === null ? (
        <>
          <ErrorAlert title="Clanki cannot use this service now" error={lastError} />
          <ErrorAlert title="Could not sign in" error={signIn.error} />
          {canSignIn ? (
            <Button size="sm" disabled={signIn.isStarting} onClick={signIn.start}>
              <KeyRound aria-hidden />
              {signIn.isStarting ? "Opening the sign-in…" : "Sign in again"}
            </Button>
          ) : (
            <Note>To sign in again, open the Clanki app on your computer or phone.</Note>
          )}
        </>
      ) : (
        <McpSignInSteps page={signIn.page} onCancel={signIn.cancel} />
      )}
      <ErrorAlert title="Could not cancel the sign-in" error={signIn.cancelError} />
    </div>
  );
}
