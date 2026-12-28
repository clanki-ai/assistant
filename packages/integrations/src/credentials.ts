import * as Effect from "effect/Effect";
import * as FiberHandle from "effect/FiberHandle";
import * as Schedule from "effect/Schedule";
import * as Semaphore from "effect/Semaphore";

import { AppError, type ReportError } from "@clanki/contracts/errors";
import type { CredentialStore } from "@clanki/db/credentials";

const ERASE_RETRY = "30 seconds";

export type CredentialSettings = {
  readonly credentials: CredentialStore;
  readonly onError: ReportError;
};

type CredentialKind = "mail" | "icloud";

class CredentialKeyUnusable extends AppError {
  readonly _tag = "CredentialKeyUnusable";

  constructor(cause: unknown) {
    const reason = cause instanceof Error ? cause.message : "It could not be stored safely.";
    super(reason, "credential_key_unusable", 500, { cause });
  }
}

export const createCredential = (
  { credentials, onError }: CredentialSettings,
  kind: CredentialKind,
  value: string,
) =>
  Effect.try({
    try: () => credentials.create(kind, value),
    catch: (cause) => new CredentialKeyUnusable(cause),
  }).pipe(
    Effect.tapError(({ cause }) =>
      Effect.sync(() => onError(cause, { source: `${kind}_credentials` })),
    ),
  );

/** Fails while another program reads the database. The change itself is saved by then. */
export const eraseRemoved = Effect.fnUntraced(function* (
  { credentials, onError }: CredentialSettings,
  kind: CredentialKind,
  { changes, eraser }: { changes: Semaphore.Semaphore; eraser: FiberHandle.FiberHandle },
) {
  const eraseLater = Semaphore.withPermit(changes, credentials.eraseRemoved).pipe(
    Effect.retry(Schedule.spaced(ERASE_RETRY)),
    Effect.delay(ERASE_RETRY),
  );
  yield* FiberHandle.clear(eraser);
  yield* credentials.eraseRemoved.pipe(
    Effect.catchTag("CredentialsNotErased", (error) => {
      onError(error, { source: `${kind}_credentials` });
      return FiberHandle.run(eraser, eraseLater);
    }),
  );
});
