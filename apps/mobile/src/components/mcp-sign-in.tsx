import { type ReactNode, useState } from "react";
import { Keyboard, Text } from "react-native";

import { cancelMcpSignIn } from "@clanki/client/data/mcp-servers";
import { useMutation } from "@clanki/client/react";
import { getAccessUrl } from "@clanki/client/server-offer";
import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { OpenPage } from "#/components/open-page.tsx";
import {
  canSignInHere,
  type connectMcpServer,
  ON_COMPUTER,
  type SignInCode,
} from "#/lib/mcp-sign-in.ts";
import { useColors } from "#/lib/theme.ts";

type McpSignInProps = {
  name: string;
  catalogId: string | null;
  label: string;
  isPrimary?: boolean;
  isDisabled?: boolean;
  write: ReturnType<typeof connectMcpServer>;
  onConnected?: (server: McpServerRecord) => void;
  /** What the user fills in first. */
  children?: ReactNode;
};

/** For a server that the screen knows already, the list of servers tells when it is done. */
export function McpSignIn({
  name,
  catalogId,
  label,
  isPrimary = true,
  isDisabled = false,
  write,
  onConnected,
  children,
}: McpSignInProps) {
  const signIn = useMutation(write);
  const cancel = useMutation(cancelMcpSignIn);
  const [code, setCode] = useState<SignInCode | null>(null);
  const [hasStopped, setHasStopped] = useState(false);
  if (!canSignInHere(catalogId)) {
    return (
      <BodyText isMuted>
        {`To connect ${name} on this phone, update it to iOS 17.4 or later. Or ${ON_COMPUTER}`}
      </BodyText>
    );
  }
  if (code) {
    return (
      <CodeSteps
        code={code}
        onCancel={() => {
          signIn.cancel();
          cancel.run();
        }}
      />
    );
  }
  return (
    <>
      {children}
      <ErrorAlert title="Could not cancel the sign-in" error={cancel.error} />
      <ErrorAlert title={`Could not connect ${name}`} error={signIn.error} />
      {hasStopped ? (
        <BodyText isMuted>
          {`The sign-in did not finish, so ${name} is not connected. Try again, or ${ON_COMPUTER}`}
        </BodyText>
      ) : null}
      <Button
        label={signIn.isPending ? "Connecting…" : label}
        isPrimary={isPrimary}
        isSmall
        isDisabled={isDisabled || signIn.isPending}
        onPress={() => {
          // The keyboard can cover the error.
          Keyboard.dismiss();
          setHasStopped(false);
          signIn.run(setCode, {
            onSuccess: (server) => {
              if (server) {
                onConnected?.(server);
              } else {
                setHasStopped(true);
              }
            },
          });
        }}
      />
    </>
  );
}

function CodeSteps({ code: { code, url }, onCancel }: { code: SignInCode; onCancel: () => void }) {
  const colors = useColors();
  return (
    <>
      <BodyText>1. Copy this code. Touch and hold it to do that.</BodyText>
      <Text
        selectable
        style={{ color: colors.text, fontSize: 26, fontWeight: "600", letterSpacing: 3 }}
      >
        {code}
      </Text>
      <BodyText>2. Open the sign-in page, enter the code, and allow Clanki.</BodyText>
      <OpenPage label="Open sign-in page" url={url} isPrimary />
      <BodyText>3. Come back here. Clanki notices when you are done.</BodyText>
      <BodyText isMuted>
        Never enter a code that someone else sent you. It would give them your access.
      </BodyText>
      <Button label="Cancel" isSmall onPress={onCancel} />
    </>
  );
}

/** For a service where signing in alone gives access to only what is public. */
export function McpAccess({ server }: { server: McpServerRecord }) {
  const url = getAccessUrl(server);
  return url === null ? null : (
    <>
      <BodyText isMuted>
        Clanki sees only what is public, until you choose what else it can read.
      </BodyText>
      <OpenPage label={`Choose on ${server.name}`} url={url} />
    </>
  );
}
