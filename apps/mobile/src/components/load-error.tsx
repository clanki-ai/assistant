import { Unreachable } from "@clanki/client/errors";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { useConnection } from "#/lib/connection.ts";

type LoadErrorProps = {
  title: string;
  error: Error | null;
  isRetrying: boolean;
  onRetry: () => void;
};

export function LoadError({ title, error, isRetrying, onRetry }: LoadErrorProps) {
  const { host } = new URL(useConnection().origin);
  const isUnreachable = error instanceof Unreachable;
  return (
    <ErrorAlert
      title={isUnreachable ? "Cannot reach your server" : title}
      error={error}
      action={
        <>
          {isUnreachable ? <BodyText isMuted>{host}</BodyText> : null}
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
