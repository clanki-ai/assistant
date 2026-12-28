import { Unreachable } from "@clanki/client/errors";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { useConnection, useSpace } from "#/lib/connection.ts";
import { getServerName } from "#/lib/server-name.ts";

type LoadErrorProps = {
  title: string;
  error: Error | null;
  isRetrying: boolean;
  onRetry: () => void;
};

export function LoadError({ title, error, isRetrying, onRetry }: LoadErrorProps) {
  const connection = useConnection();
  const space = useSpace();
  const computer = space === null ? "your computer" : `“${space}” right now`;
  const isUnreachable = error instanceof Unreachable;
  return (
    <ErrorAlert
      title={isUnreachable ? `Cannot reach ${computer}` : title}
      error={error}
      action={
        <>
          {isUnreachable && connection.type === "token" ? (
            <BodyText isMuted>{getServerName(connection)}</BodyText>
          ) : null}
          <Button
            label={isRetrying ? "Trying…" : "Try again"}
            isDisabled={isRetrying}
            onPress={onRetry}
          />
        </>
      }
    />
  );
}
