# Core types

Design for the first two items of phase 2 ("Track my parcels") of [#163](https://github.com/ruudandriessen/ontology/issues/163): the seven core types, and how today's `email` and `person` map to them.

Written on 25 December 2026 against `refactor/decouple-cloudflare` (#165, `4ae3baa`). File references point at that branch. Statements marked **(tested)** were run against that code, or against a throwaway prototype of this design on libSQL.

## The model in short

1. **Core types are ordinary tables, defined in code.** The system owns their fields. Everything a user or agent adds gets the prefix `x_`, so the two can never collide.
2. **A record is the outcome of its facts.** A fact says "mail 3 says the status of parcel 1 is `shipped`", or "the user says its name is X". The table row holds the current winner per field.
3. **A record is found by its keys**, such as a tracking code or a mail address. One record can have several keys, and keeps old ones.

Facts and keys are two new internal tables. Between them they cover provenance, status history, user corrections, rebuilding, duplicates, and mail that is processed out of order. Links stay as they are for now.

## What "fixed" means

|                                       | System                                               | User or agent                                 |
| ------------------------------------- | ---------------------------------------------------- | --------------------------------------------- |
| Core types and their fields           | Defines them. Adds optional fields in later releases | Changes values, never the definition          |
| Extra fields and links on a core type | Never touches them                                   | Adds `x_gift_message`, or a link `x_gift_for` |
| Own types                             | Never touches them                                   | Adds `x_subscription`                         |

The create tools add the prefix when it is missing and return the final name. The UI hides it.

**Why a prefix.** SQLite puts all tables in one namespace, and we never rename. Without a prefix, a user's `facts` table makes a later app migration that creates `facts` fail at startup **(tested)**. The same goes for a user column that a later release wants to use. A prefix rules this out, needs no column registry, and shows ownership in the name itself.

**Definition.** One TypeScript object per type, which replaces the entity part of the integration contract:

```ts
type CoreField = {
  name: string;
  type: "text" | "integer" | "real" | "boolean" | "date" | "datetime" | "enum";
  options?: string[]; // enum
  required?: boolean;
  description: string; // shown to the agent
  rule?: "sticky" | "latest" | "progress"; // which fact wins, default "sticky"
};

type CoreType = {
  name: string;
  version: number;
  writtenBy: "integration" | "anyone"; // x_ fields can always be written
  fields: CoreField[];
  links: { name: string; target: string }[];
  keys: {
    kind: string;
    fields: string[];
    exclusive: boolean;
    normalize: (values: string[]) => string;
  }[];
};
```

Storage of the new field types: `date` is text `YYYY-MM-DD`. `datetime` is an integer in milliseconds, as `received_at` is today. `enum` is text without a `CHECK`, because SQLite cannot widen a `CHECK` later. The write function accepts ISO strings and converts them, and rejects unknown enum values.

**Upgrades.** When a space opens, the system compares the definitions with the tables and adds what is missing, as `ensureIntegrationSchema` does today. The rules:

- Only new types, new optional fields, new links and new enum options. No renames, removals or type changes.
- A field added after the first release is never required.
- `x_` columns are ignored by the comparison.
- A changed `rule` recomputes rows from their facts. A new field is filled by a rebuild from the source mail.

## The types

All have `id`. "Req." means required. The rule is `sticky` unless stated.

### Message

One mail, later also a message from another channel. Written by integrations only. It is a mirror, so its core fields have no facts.

| Field                 | Type           | Notes                                                                     |
| --------------------- | -------------- | ------------------------------------------------------------------------- |
| `channel`             | enum, req.     | `email`                                                                   |
| `direction`           | enum, req.     | `in`, `out`                                                               |
| `subject`             | text           |                                                                           |
| `from_address`        | text           | Normalized. Empty when unknown, instead of `unknown@invalid`              |
| `from_name`           | text           | The display name in the header                                            |
| `to_addresses`        | text           | Normalized, comma separated, To and Cc                                    |
| `received_at`         | datetime, req. |                                                                           |
| `thread_key`          | text           | Gmail thread id                                                           |
| `internet_message_id` | text           | `Message-ID` header, to recognize the same mail in a second account later |
| `snippet`             | text           |                                                                           |
| `body`                | text           | Readable text, always filled when the mail has any                        |

- **Links:** `sender` to Person, optional.
- **Identity:** the integration's own id, in `integration_external_ids` as today.
- **Full mail:** `body` is what people and agents read. It comes from the plain-text part, or is converted from the HTML when that part is missing or empty. The original HTML and plain text move to an internal table `message_originals` (`message_id` primary key, `text`, `html`), deleted together with the message. That keeps large HTML out of row lists, trigger snapshots and webhook payloads, and `body` can be regenerated when the conversion improves.

### Person

| Field   | Type | Notes           |
| ------- | ---- | --------------- |
| `name`  | text |                 |
| `email` | text | Primary address |
| `phone` | text |                 |

- **Links:** none.
- **Identity:** exclusive key `email`, trimmed and lowercased. Further addresses are extra keys on the same person, so one person has many addresses.
- **Name variants:** a name never identifies anyone. "J. de Vries" and "Jan de Vries" on one address are one person. Sync fills `name` only when it is empty and the user has not cleared it.
- **Two addresses of one human:** never joined automatically. The user or agent merges them, and both keys then point to the remaining person, so it stays merged.
- **Who becomes a Person:** see [decision 1](#decisions-for-the-user).

### Parcel

| Field             | Type       | Rule     | Notes                                                                                                    |
| ----------------- | ---------- | -------- | -------------------------------------------------------------------------------------------------------- |
| `name`            | text       | sticky   | What is in it                                                                                            |
| `merchant`        | text       | sticky   |                                                                                                          |
| `order_number`    | text       | sticky   |                                                                                                          |
| `carrier`         | text       | sticky   | `postnl`, `dhl`, `dpd`, ... Free text                                                                    |
| `tracking_code`   | text       | sticky   |                                                                                                          |
| `tracking_url`    | text       | sticky   |                                                                                                          |
| `status`          | enum, req. | progress | `ordered`, `shipped`, `out_for_delivery`, `delivery_failed`, `ready_for_pickup`, `delivered`, `returned` |
| `status_at`       | datetime   |          | Set by the system: when the winning status was observed                                                  |
| `expected_date`   | date       | latest   |                                                                                                          |
| `expected_window` | text       | latest   | `14:05-16:35`, local time                                                                                |
| `delivery_note`   | text       | latest   | "Bij de buren, nr. 12", or the pickup point                                                              |

- **Links:** none. The source mails are in its facts.
- **Identity:** exclusive key `tracking`, uppercased with only letters and digits. Shared key `order`, the order number normalized the same way.
- **The carrier is not part of the key.** Webshop mail often leaves the carrier out or names it loosely, and then one parcel would become two. The accepted risk is two carriers using the same code.
- **No separate status-history type.** The history is the list of `status` facts.

### Event, Task, Place, Document

Enough to show that the model holds. Nothing in the parcel case writes them.

| Type     | Fields                                                                                                                                                                       | Links                                                     | Identity                                                                                 |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Event    | `title` req., `starts_at` datetime req., `ends_at` datetime, `all_day` boolean, `location` text, `description`, `status` enum (`confirmed`, `tentative`, `cancelled`) latest | `place` to Place. Participants later, see [links](#links) | Calendar UID plus occurrence, exclusive. Otherwise `origin`                              |
| Task     | `title` req., `notes`, `status` enum req. (`open`, `done`) latest, `due_date` date latest, `completed_at` datetime latest                                                    | none                                                      | `origin`                                                                                 |
| Place    | `name` req., `address`, `postal_code`, `house_number`, `city`, `country` (`NL`), `latitude` and `longitude` real                                                             | none                                                      | Country, postal code and house number, exclusive. In the Netherlands that is one address |
| Document | `title` req., `kind` text, `file_name`, `mime_type`, `size_bytes` integer, `sha256`, `issued_on` date                                                                        | `message` to Message                                      | `sha256`, exclusive                                                                      |

`origin` is the fallback for types without a natural key: automation, source mail and position in the step's list. Running the same mail twice then updates the same task instead of adding one.

## Facts

```sql
CREATE TABLE facts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id INTEGER NOT NULL REFERENCES ontology_entities(id),
  row_id INTEGER NOT NULL,
  field TEXT NOT NULL,
  value TEXT NOT NULL,            -- JSON
  source TEXT NOT NULL,           -- 'user' | 'automation' | 'integration'
  automation_id INTEGER REFERENCES automations(id) ON DELETE SET NULL,
  message_id INTEGER REFERENCES message(id) ON DELETE SET NULL,
  observed_at INTEGER NOT NULL,   -- when it was true: the mail's date, or now for a user
  created_at INTEGER NOT NULL
);
```

Every write to a record, except to Message's core fields, goes through one function. In a single transaction it finds the record, stores facts, recomputes the changed columns and updates keys. After the commit it publishes at most one event per record, and only when a visible value changed.

- **Empty values from an automation are not facts.** A mail without a delivery date does not clear the date.
- **`observed_at` is the mail's date, not the processing time.** The runner handles 8 jobs at once and the first Gmail sync stores the newest mail first, so processing order means nothing.
- **Only changed fields become user facts**, because a form sends all of them.
- **Edits through chat count as the user's**, since the user asked for them. Inserts through chat too.

### Which fact wins

| Rule       | Mail against mail           | After a user correction                                                      |
| ---------- | --------------------------- | ---------------------------------------------------------------------------- |
| `sticky`   | Newest mail                 | The user, always                                                             |
| `latest`   | Newest mail                 | The user, until a newer mail arrives                                         |
| `progress` | Furthest stage, then newest | Mail older than the correction no longer counts. Newer mail competes with it |

Stages for `status`: `ordered`, then `shipped`, then `out_for_delivery` / `delivery_failed` / `ready_for_pickup`, then `delivered`, then `returned`. So a webshop's late "verzonden" mail does not undo "onderweg", and a review request does not undo "bezorgd".

### Provenance

One parcel fed by five mails has facts with five different `message_id`s. "Where does this come from" is a query on `facts`, per record or per field. The agent and UI get it through a read of a record's history.

When a mail is deleted, its facts stay with an empty `message_id`, so the parcel and its history survive **(tested)**.

### Rebuild

Rebuilding a type runs its automation again over the existing mail, oldest first. A run replaces the facts that the same automation, or a deleted one, took from that mail before. At the end of the run, old facts from that mail that were not written again are removed too, which covers a mail that now turns out not to be about a parcel. Records left without any fact are removed, unless another record links to them.

User facts are never touched. Facts whose mail is gone are kept, because they cannot be extracted again. Records keep their `id`, so links stay valid. In the prototype a rebuild gave an identical row, with the corrected name intact **(tested)**.

This also makes retries safe: a step that runs twice replaces its own facts.

## Keys

```sql
CREATE TABLE record_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id INTEGER NOT NULL REFERENCES ontology_entities(id),
  kind TEXT NOT NULL,             -- 'tracking', 'order', 'email', 'origin', ...
  value TEXT NOT NULL,            -- normalized
  exclusive INTEGER NOT NULL,     -- 1: belongs to one record
  row_id INTEGER                  -- NULL: the user deleted this record
);
CREATE UNIQUE INDEX record_keys_exclusive ON record_keys (entity_id, kind, value) WHERE exclusive = 1;
```

Finding the record for incoming values:

1. **An exclusive key matches:** use that record.
2. **Otherwise a shared key matches exactly one record** that has no conflicting exclusive key: use that one. For parcels: same order number, and no tracking code yet.
3. **A shared key matches several:** write nothing and report `ambiguous`. A mail that names only the order cannot say which of its two parcels it means.
4. **Nothing matches:** create a record.

- **Two records turn out to be one.** If a mail holds both the tracking code of one parcel and the order number of another that has no code, the two are merged. The user's "these are the same" uses the same merge: move facts, keys and links, then remove the emptied row.
- **Order does not matter.** Five mails in all 120 orders, submitted at the same time, gave one parcel with the same values each time **(tested)**.
- **A corrected key keeps the old one.** If the user fixes a misread tracking code, the misread one still finds the parcel at the next rebuild **(tested)**.
- **Deleted stays deleted.** When the user removes a record, its keys stay with an empty `row_id`. Later mail about it is skipped **(tested)**.

Finding and writing must happen in one write transaction, one at a time. The unique index is the safety net.

## Links

Today a link is a column on the source, for example `message.sender_id`. That holds one target per record.

**For parcels this is enough, so link storage does not change now.** The one many-to-many relation, parcels and mails, needs a date and a value per pair, and facts hold those.

What columns cannot express: several targets (participants of an event), a link from a type to itself (a task under a task), and "about anything". The smallest change, to make when Event gets participants:

- Add `cardinality` (`one` or `many`) to `ontology_links`. Existing links are `one` and keep their column.
- Store `many` links in one table: `ontology_edges (link_id, source_row_id, target_row_id)`, unique together. A new `many` link is then one registry row, without a schema change.
- Allow a type to link to itself.
- The app removes edges when it deletes a record, since the database cannot enforce them.

"About anything" needs no feature: the agent adds one link per target type.

## Mapping `email` and `person`

Both tables go away. There is no data to keep, and a development data directory is wiped rather than migrated. The Gmail contract no longer creates entities. It only says how a Gmail message becomes a Message.

| Today                               | New                                                                                      |
| ----------------------------------- | ---------------------------------------------------------------------------------------- |
| `email`                             | `message`, `channel = 'email'`                                                           |
| `subject`, `snippet`, `received_at` | Same. `subject` may be empty instead of "(no subject)"                                   |
| `sender_email`                      | `from_address`, plus the new `from_name`                                                 |
| `body_text`                         | `body`, also filled for HTML-only mail. Original in `message_originals.text`             |
| `body_html`                         | `message_originals.html`                                                                 |
| `sender_id`                         | Same link to Person. Declared today but never filled                                     |
| Not stored                          | `to_addresses`, `direction`, `thread_key`, `internet_message_id`                         |
| `person` (`email` req., `name`)     | `person`, with `email` optional and addresses as keys. Today sync never creates a person |
| `managed_by = 'gmail'`              | `managed_by = 'core'`. `contract_version` holds the version of the core type             |

Message rows stay read-only for users and automations, apart from `x_` fields. An automation may then label mail, which is impossible today. Person rows become editable.

## Walk-through: track my parcels

A made-up order at a Dutch webshop, delivered by PostNL. DHL works the same with other codes. The values come from the prototype run **(tested)**.

| #   | Mail                                                | What the agent reads                             | Result                                                        |
| --- | --------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------- |
| 1   | 22 Dec 10:02, webshop: "Bedankt voor je bestelling" | order `A000 123 456`, "Bouwset", expected 24 Dec | No match, so parcel 1 is **created** as `ordered`. Key: order |
| 2   | 23 Dec 17:40, webshop: "Je bestelling is verzonden" | same order, tracking `3SABCD1234567`, PostNL     | Found by **order**. `shipped`. Adds key: tracking             |
| 3   | 23 Dec 21:15, PostNL: "Je pakket komt morgen"       | tracking, 24 Dec, 14:05-16:35                    | Found by **tracking**. Still `shipped`, now with a window     |
|     | The user renames it to "Cadeau voor Sam"            |                                                  | User fact on `name`                                           |
| 4   | 24 Dec 13:10, PostNL: "De bezorger is onderweg"     | tracking, 14:40-15:10                            | `out_for_delivery`, narrower window                           |
| 5   | 24 Dec 14:52, PostNL: "Je pakket is bezorgd"        | tracking, "bij de buren, nr. 12"                 | `delivered`, with the note                                    |

At the end there are 5 `message` rows, 1 `parcel`, 2 keys, and facts from 5 mails and the user. There are no link columns on the parcel, and no person, since the user never wrote to these senders.

```text
parcel 1   Cadeau voor Sam · Webshop · postnl 3SABCD1234567 · delivered · Bij de buren, nr. 12
history    22 Dec 10:02  ordered            mail 1
           23 Dec 17:40  shipped            mail 2
           23 Dec 21:15  shipped            mail 3
           24 Dec 13:10  out_for_delivery   mail 4
           24 Dec 14:52  delivered          mail 5
```

**If mail 2 never comes**, nothing connects PostNL's mail to the order. The result is one parcel stuck on `ordered` and a second one that gets delivered. The design does not guess from the shop name, because a wrong merge is worse than a visible duplicate. The user merges the two. How often this happens is the first thing to measure on a real inbox.

### The automation with today's steps

This passes today's validator **(tested)**, given a `message` and a `parcel` type:

```json
{
  "version": 1,
  "trigger": {
    "type": "row.created",
    "entity": "message",
    "filter": { "all": [{ "field": "body", "op": "contains", "value": "pakket" }] }
  },
  "steps": [
    {
      "key": "read",
      "type": "run_agent",
      "prompt": "Lees deze mail. Gaat hij over een bestelling of pakket voor de ontvanger? Vul alleen in wat er staat.",
      "context": [
        {
          "source": "path",
          "path": "trigger.row",
          "fields": ["subject", "from_address", "received_at", "body"]
        }
      ],
      "outputSchema": {
        "has_tracking": { "type": "boolean" },
        "tracking_code": { "type": ["string", "null"] },
        "carrier": { "type": ["string", "null"] },
        "status": {
          "type": "string",
          "enum": ["ordered", "shipped", "out_for_delivery", "delivered"]
        },
        "expected_date": { "type": ["string", "null"] }
      }
    },
    {
      "key": "save",
      "type": "upsert_row",
      "entity": "parcel",
      "when": { "path": "steps.read.has_tracking", "op": "truthy" },
      "matchOn": { "tracking_code": "{{steps.read.tracking_code}}" },
      "values": {
        "carrier": "{{steps.read.carrier}}",
        "status": "{{steps.read.status}}",
        "expected_date": "{{steps.read.expected_date}}"
      }
    }
  ]
}
```

It handles mails 3 to 5 if they arrive in order. It misses mail 1, does not connect it to mail 2, and clears the expected date whenever a mail leaves it out.

### What the steps cannot express yet

Needed for parcels:

| Missing                                              | Proposal                                                                                                                                                   |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Match on tracking code, else on order number         | New step `save_record`. The type's keys do the matching, so the definition holds no matching logic. For an `x_` type it takes a list of field names as key |
| Record which mail a value came from, and when        | `save_record` takes both from the trigger                                                                                                                  |
| Several parcels in one mail                          | `forEach` on `save_record`, pointing at a list in the agent's output. Templates cannot read lists today                                                    |
| "Any of these words", ignoring case                  | `any` next to `all` in filters, and case-insensitive `contains`                                                                                            |
| Run over existing mail, and over the same mail again | Not a step: a run request on the automation, with one run per mail. Results of a preview are `save_record` without the commit                              |

The save step then becomes:

```json
{
  "key": "save",
  "type": "save_record",
  "entity": "parcel",
  "forEach": "steps.read.parcels",
  "values": {
    "tracking_code": "{{item.tracking_code}}",
    "order_number": "{{item.order_number}}",
    "status": "{{item.status}}"
  }
}
```

Its output lists each record with `created`, `updated`, `ambiguous` or `suppressed`. `insert_row`, `update_row` and `upsert_row` keep working, through the same write function.

Not needed for parcels, and separate items in the issue: schedule triggers, and one automation starting another.

## Gaps in today's code

All in the code of #165 and older than that PR. Items marked **(tested)** were reproduced.

1. **`upsert_row` can overwrite the wrong record (tested).** If the match value is missing from the agent's output, the filter is empty and the first row of the table is updated. If it is `null`, any record without a value matches. `automations/executor.ts:131`
2. **Unknown keys in a definition are dropped without an error (tested).** A filter written as `any` is accepted and removed, so the automation runs on every mail. `automations/types.ts:28`
3. **`outputSchema` in normal JSON Schema form is rejected (tested)** once a later step uses it. Only a flat list of fields works, while the agent step itself supports both. `automations/reference-validation.ts:66`
4. **Enum and nullable fields are not checked (tested).** Status `"nonsense"` and a numeric tracking code pass. `automations/output-schema.ts`
5. **Simultaneous upserts create duplicates (tested).** Three at once gave three parcels.
6. **A null from an automation clears a value, and any automation overwrites a user's edit (tested).**
7. **HTML-only mail reaches the agent without its text.** `body_html` is excluded and `body_text` is empty, so only the snippet is left. Text is also cut at 8,000 characters. `automations/context.ts`
8. **The agent gets the mail's date in milliseconds**, which is a poor basis for reading "morgen". It needs a local date with weekday.
9. **`person` is never filled.** The contract declares `sender` and its rule, and nothing reads them.
10. **Deleting a mail that a record links to breaks halfway (tested).** The external id is removed, then the foreign key blocks the row. Sync counts an error and moves on, so the row stays and sync no longer knows it. `ontology/rows.ts:432`
11. **Sync can lose mail.** A message that fails is counted while the cursor moves past it. After a first sync the cursor is read after listing, so mail arriving in between is skipped. `integrations/sync.ts`
12. **Boolean fields do not survive a second schema check (tested).** They are stored as `INTEGER`, read back as integer, and then conflict with the contract. `ontology/ddl.ts:17`
13. **`row.updated` fires for unchanged rows**, and `previousRow` is never filled.
14. **A link onto an existing plain column gives a raw SQL error (tested)** instead of a clear message. `ontology/links.ts:46`

## Steps

### Before the monorepo move

Small fixes in existing files that move along unchanged. They can start once #165 and #166 are merged.

1. `upsert_row` fails when a match value is missing or empty (gap 1).
2. Reject unknown keys in definitions. Accept both `outputSchema` forms, and check enum and nullable (gaps 2 to 4).
3. Give agents a readable date, and convert HTML-only mail to text (gaps 7 and 8).
4. Do not move the sync cursor past failed mail, and make deleting a mail atomic (gaps 10 and 11).
5. Reserve the seven core names, and require the `x_` prefix for new types, fields and links. Early, because names can never change afterwards.
6. Add `any` and case-insensitive matching to filters.

### After `packages/db` and `packages/engine` exist

These add tables and rewrite `rows.ts`, `schema.ts` and the contracts, which the move also touches.

7. Core type definitions and the check that adds what is missing, replacing the entity part of the integration contract. Includes the new field types and gap 12.
8. `message_originals`, and Gmail sync writing `message`. Remove `email`. Update the chat prompt, reserved names and entity pages.
9. `facts` and `record_keys`, with the one write function and tests for the rules above. Route the API, the chat tools and the existing steps through it (gaps 5, 6 and 13).
10. Person from sent mail, including the `sender` link on earlier messages.
11. `save_record` with `forEach`. Agent instructions for the parcel automation.
12. Run an automation over existing mail, with preview. Then rebuild, which is the same run plus the clean-up of old facts.
13. Show a record's history with its source mails, and "undo my correction", which removes the user fact.
14. Merge two records, as an action for the user and the agent.

Later: `many` links, when Event gets participants.

Steps 7 to 12 are what the parcel case needs. Test step 11 on a real inbox before building 13 and 14.

## Decisions for the user

1. **Who becomes a Person?** Recommended: only people you have written to yourself. Every message keeps the sender's name and address anyway. The alternative, every sender, fills the list with shops and no-reply addresses.
2. **Does your correction always win?** Recommended: yes for facts such as the name or shop. For status and delivery time, until a newer mail arrives. Otherwise a parcel you corrected to "shipped" would never become "delivered".
3. **Is an order already a parcel?** Recommended: yes, shown as "ordered" from the confirmation on. The cost is an occasional duplicate when no mail connects the order to the tracking code.
4. **What happens when you delete a mail in Gmail?** Recommended: the mail is removed here too, and the parcel with its history stays.
5. **Which mail does the AI read?** Recommended: only mail that contains words such as "pakket", "bestelling" or "track & trace". That is cheaper and sends less of your mail to the provider, but it can miss a parcel. The alternative is all incoming mail.
