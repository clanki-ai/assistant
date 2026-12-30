import { createHash } from "node:crypto";

import { and, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import type { OntologyEventSource } from "@clanki/contracts/ontology/types";
import { icloudContacts } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { deleteRowByExternalKey, upsertRow } from "@clanki/ontology/rows";

import { icloudContactsContract } from "../contracts/icloud.ts";
import { ensureIntegrationTable } from "../schema.ts";
import { downloadContacts, listContacts } from "./carddav.ts";
import type { IcloudLogin } from "./dav.ts";
import { readContact } from "./vcard.ts";
import { writeAs } from "./write-rows.ts";

const CONTACTS_PER_REQUEST = 50;

const listSaved = (integrationId: number) =>
  query((db) =>
    db.select().from(icloudContacts).where(eq(icloudContacts.integrationId, integrationId)),
  );

const toKey = (integrationId: number, externalId: string) => ({
  integrationId,
  externalKind: "contact",
  externalId,
});

/** Only the contacts that are new or changed, because their versions are saved. */
export const downloadChanges = Effect.fnUntraced(function* (
  integrationId: number,
  login: IcloudLogin,
) {
  const versions = yield* listContacts(login);
  const saved = new Map((yield* listSaved(integrationId)).map((one) => [one.url, one.version]));
  const wanted = [...versions].flatMap(([url, version]) =>
    saved.get(url) === version ? [] : [url],
  );
  const changed = [];
  for (let start = 0; start < wanted.length; start += CONTACTS_PER_REQUEST) {
    const urls = wanted.slice(start, start + CONTACTS_PER_REQUEST);
    for (const { url, text } of yield* downloadContacts(login, urls)) {
      const version = versions.get(url);
      if (version !== undefined) {
        changed.push({ url, version, row: readContact(text) });
      }
    }
  }
  return { changed, isPresent: (url: string) => versions.has(url) };
});

export const saveContacts = Effect.fnUntraced(function* (
  integrationId: number,
  { changed, isPresent }: Effect.Success<ReturnType<typeof downloadChanges>>,
  source: OntologyEventSource,
) {
  const table = yield* ensureIntegrationTable(icloudContactsContract);
  const write = writeAs(source);
  const saved = yield* listSaved(integrationId);
  const hashes = new Map(saved.map(({ url, hash }) => [url, hash]));

  for (const { url, version, row } of changed) {
    const key = toKey(integrationId, url);
    const state = {
      version,
      hash: createHash("sha256").update(JSON.stringify(row)).digest("base64"),
    };
    const saveState = query((db) =>
      db
        .insert(icloudContacts)
        .values({ integrationId, url, ...state })
        .onConflictDoUpdate({
          target: [icloudContacts.integrationId, icloudContacts.url],
          set: state,
        }),
    );
    // A new photo changes the contact, but not its row.
    const isSame = row === null || hashes.get(url) === state.hash;
    yield* write(isSame ? saveState : Effect.andThen(upsertRow(table, row, key), saveState));
  }

  for (const { url } of saved) {
    if (isPresent(url)) {
      continue;
    }
    const remove = Effect.andThen(
      deleteRowByExternalKey(table, toKey(integrationId, url)),
      query((db) =>
        db
          .delete(icloudContacts)
          .where(and(eq(icloudContacts.integrationId, integrationId), eq(icloudContacts.url, url))),
      ),
    ).pipe(
      // It stays for as long as another row links to it.
      Effect.catchTag("RowReferenced", () => Effect.void),
    );
    yield* write(remove);
  }
});

export const deleteContacts = Effect.fnUntraced(function* (
  integrationId: number,
  source: OntologyEventSource,
) {
  // Without contacts there may be no table, and this must not create one.
  if ((yield* listSaved(integrationId)).length > 0) {
    yield* saveContacts(integrationId, { changed: [], isPresent: () => false }, source);
  }
});
