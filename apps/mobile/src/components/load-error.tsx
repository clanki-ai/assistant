import { ErrorAlert } from "#/components/error-alert.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { hasErrorCode } from "#/lib/api/client.ts";
import { useConnection } from "#/lib/connection.ts";

type LoadErrorProps = {
  /** Names what did not load. */
  title: string;
  error: Error | null;
  isRetrying: boolean;
  onRetry: () => void;
};

/** Says that something did not load, and when that is because the server does not answer. */
export function LoadError({ title, error, isRetrying, onRetry }: LoadErrorProps) {
  const { host } = new URL(useConnection().origin);
  const isUnreachable = hasErrorCode(error, "unreachable");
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
