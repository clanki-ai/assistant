import { checkSession } from "@clanki/client/data/session";
import type { OlderSide } from "@clanki/client/errors";
import { useMutation } from "@clanki/client/react";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Page } from "#/components/page.tsx";

const PROBLEMS: Record<OlderSide, { title: string; message: string }> = {
  server: {
    title: "Update Clanki on your computer",
    message: "It is older than Clanki on this phone. Update it there, and try again.",
  },
  app: {
    title: "Update Clanki on this phone",
    // An update is downloaded at one start of the app, and used from the next one.
    message:
      "It is older than Clanki on your computer. Close Clanki and open it again, twice. If that does not help, update it in TestFlight.",
  },
};

/** In place of all screens, which could not read what the server says. */
export function UpdateNotice({ older }: { older: OlderSide }) {
  const check = useMutation(checkSession);
  const { title, message } = PROBLEMS[older];
  return (
    <Page>
      <ErrorAlert title={title} error={message} />
      <ErrorAlert title="Could not check again" error={check.error} />
      <Button
        label={check.isPending ? "Trying…" : "Try again"}
        isDisabled={check.isPending}
        onPress={() => check.run()}
      />
    </Page>
  );
}
