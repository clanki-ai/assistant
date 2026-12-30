import { getRouteApi } from "@tanstack/react-router";
import { KeyRound } from "lucide-react";
import { type ReactElement, type ReactNode, useState } from "react";

import { getServerStatus } from "@clanki/client/connections";
import { sendMessage } from "@clanki/client/data/chats";
import { mcpServersQuery } from "@clanki/client/data/mcp-servers";
import { useMutation, useQuery } from "@clanki/client/react";
import {
  getContinueMessage,
  getWebServerCard,
  type WebServerCard,
} from "@clanki/client/server-offer";
import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import type { McpCatalogEntry } from "@clanki/contracts/integrations/mcp-catalog";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { StatusBadge } from "#/components/settings/IntegrationItem.tsx";
import { McpAccess } from "#/components/settings/McpAccess.tsx";
import { McpConnectEntry } from "#/components/settings/McpConnectEntry.tsx";
import { McpConnectForm } from "#/components/settings/McpConnectForm.tsx";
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
  const { session } = route.useRouteContext();
  const { data: servers, error } = useQuery(mcpServersQuery());
  const [addedId, setAddedId] = useState<string | null>(null);
  const card = getWebServerCard({ offered, addedId, servers, isLatest, isAnswering }, session.kind);
  if (card.type === "hidden") {
    return null;
  }

  return (
    <Card className="my-0.75 w-full gap-3 rounded-2xl [--card-spacing:--spacing(3.5)] md:max-w-[90%]">
      <CardContent className="flex flex-col gap-3">
        {card.type === "loading" && error ? null : (
          <CardState card={card} chatId={chatId} onAdded={({ id }) => setAddedId(id)} />
        )}
        <ErrorAlert
          title={servers ? "Could not refresh the connections" : "Could not load the connections"}
          error={error}
        />
      </CardContent>
    </Card>
  );
}

function CardState({
  card,
  chatId,
  onAdded,
}: {
  card: Exclude<WebServerCard, { type: "hidden" }>;
  chatId: string;
  onAdded: (server: McpServerRecord) => void;
}): ReactElement {
  switch (card.type) {
    case "loading":
      return <Note>Loading…</Note>;
    case "address-form":
      return <McpConnectForm onConnected={onAdded} />;
    case "connect":
      return <AvailableServer entry={card.entry} />;
    case "connect-in-app":
      return card.entry ? (
        <>
          <ServerTitle
            catalogId={card.entry.id}
            name={card.entry.name}
            description={card.entry.description}
          />
          <Note>To connect it, open the Clanki app on your computer or phone.</Note>
        </>
      ) : (
        <Note>
          To connect an MCP server of your own, open the Clanki app on your computer or phone.
        </Note>
      );
    case "sign-in-again":
      return (
        <AddedServer server={card.server}>
          <SignInAgain server={card.server} />
        </AddedServer>
      );
    case "sign-in-again-in-app":
      return (
        <AddedServer server={card.server}>
          <CannotUse server={card.server} />
          <Note>To sign in again, open the Clanki app on your computer or phone.</Note>
        </AddedServer>
      );
    case "connected":
      return (
        <AddedServer server={card.server}>
          {card.canContinue ? <Continue server={card.server} chatId={chatId} /> : null}
        </AddedServer>
      );
    case "gone":
      return <Note>This service is not connected any more.</Note>;
  }
}

function Note({ children }: { children: ReactNode }) {
  return <p className="m-0 text-sm text-muted-foreground">{children}</p>;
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

function AddedServer({ server, children }: { server: McpServerRecord; children: ReactNode }) {
  const { catalogId, name, host } = server;
  return (
    <div className="flex flex-col items-start gap-3" role="group" aria-label={name}>
      <ServerTitle
        catalogId={catalogId}
        name={name}
        description={host}
        badge={<StatusBadge status={getServerStatus(server)} />}
      />
      <McpAccess server={server} />
      {children}
    </div>
  );
}

function Continue({ server, chatId }: { server: McpServerRecord; chatId: string }) {
  const send = useMutation(sendMessage);
  return (
    <>
      <Button
        size="sm"
        disabled={send.isPending}
        onClick={() => send.run({ chatId, message: getContinueMessage(server) })}
      >
        Continue
      </Button>
      <ErrorAlert title="Could not send the message" error={send.error} />
    </>
  );
}

function CannotUse({ server }: { server: McpServerRecord }) {
  return <ErrorAlert title="Clanki cannot use this service now" error={server.lastError} />;
}

function SignInAgain({ server }: { server: McpServerRecord }) {
  const signIn = useMcpSignInAgain(server.id);
  return (
    <>
      {signIn.page === null ? (
        <>
          <CannotUse server={server} />
          <ErrorAlert title="Could not sign in" error={signIn.error} />
          <Button size="sm" disabled={signIn.isStarting} onClick={signIn.start}>
            <KeyRound aria-hidden />
            {signIn.isStarting ? "Opening the sign-in…" : "Sign in again"}
          </Button>
        </>
      ) : (
        <McpSignInSteps page={signIn.page} onCancel={signIn.cancel} />
      )}
      <ErrorAlert title="Could not cancel the sign-in" error={signIn.cancelError} />
    </>
  );
}
