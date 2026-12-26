import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { assert, afterEach, beforeEach, vi } from "vite-plus/test";

import type { AutomationStep } from "@clanki/contracts/automations/types";
import type { ReportError } from "@clanki/contracts/errors";
import type { RowValues } from "@clanki/contracts/ontology/types";
import { Db } from "@clanki/db/service";
import { createTestUser, openTestDatabase, runWithDb } from "@clanki/db/testing";
import { createEntity } from "@clanki/ontology/entities";
import { insertRows, listRows } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";

import { NonRetryableJobError } from "../jobs/index.ts";
import { subscribeAutomationsToRowEvents } from "./dispatch.ts";
import type { GenerateStructured } from "./executor.ts";
import { createAutomation } from "./registry.ts";
import { executeAutomationRun } from "./run.ts";
import { listAutomationRuns } from "./runs.ts";

const textColumn = (name: string) => ({ name, type: "text" as const, required: false });

const generate: GenerateStructured = () => Effect.die(new Error("Not part of this test"));

let database: Awaited<ReturnType<typeof openTestDatabase>>;
let userId: string;

beforeEach(async () => {
  database = await openTestDatabase();
  userId = await createTestUser(database.db);
  subscribeAutomationsToRowEvents(vi.fn<ReportError>());
  const columns = [textColumn("code"), textColumn("sender")];
  await runWithDb(createEntity({ name: "mail", columns }));
  await runWithDb(createEntity({ name: "parcel", columns: [...columns, textColumn("title")] }));
});
afterEach(() => database.dispose());

/** Triggers an automation with this step once for each mail. Returns what executes the runs. */
const runsForMails = Effect.fnUntraced(function* (step: AutomationStep, mails: RowValues[]) {
  const { id } = yield* createAutomation(userId, {
    name: "On mail",
    enabled: true,
    definition: { version: 1, trigger: { type: "row.created", entity: "mail" }, steps: [step] },
  });
  yield* insertRows("mail", mails).pipe(Effect.provideService(RowSource, { type: "api", userId }));
  return (yield* listAutomationRuns(id)).map(({ eventId }) =>
    executeAutomationRun({ automationId: id, eventId }, { checkpoint: Effect.void }, generate),
  );
});

const upsertParcel = (matchOn: RowValues): AutomationStep => ({
  key: "save",
  type: "upsert_row",
  entity: "parcel",
  matchOn,
  values: { title: "New" },
});

it.effect("fills in templates inside a longer text", () =>
  Effect.gen(function* () {
    const values = {
      title: "Parcel {{trigger.row.code}} from {{ trigger.row.sender }}",
      code: "{{trigger.row.code}}-{{trigger.rowId}}",
    };
    const step: AutomationStep = { key: "add", type: "insert_row", entity: "parcel", values };
    const [execute] = yield* runsForMails(step, [{ code: "1Z", sender: "Shop" }]);
    assert(execute);

    yield* execute;

    expect(yield* listRows("parcel")).toMatchObject([
      { title: "Parcel 1Z from Shop", code: "1Z-1" },
    ]);
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("saves braces in the data of the trigger as they are", () =>
  Effect.gen(function* () {
    const step: AutomationStep = {
      key: "save",
      type: "upsert_row",
      entity: "parcel",
      matchOn: { code: "{{trigger.row.code}}" },
      values: { title: "{{trigger.row.sender}}" },
    };
    const mail = { code: "Hi {{first_name}}, order", sender: "x {{trigger.row.code}}" };

    for (const execute of yield* runsForMails(step, [mail, mail])) {
      yield* execute;
    }

    expect(yield* listRows("parcel")).toStrictEqual([
      { id: 1, code: mail.code, sender: null, title: mail.sender },
    ]);
  }).pipe(Effect.provide(Db.layer)),
);

it.effect.each<[string, RowValues, RowValues]>([
  ["is not in the event", { code: "{{trigger.row.missing}}" }, { code: "1Z" }],
  ["is null", { code: "{{trigger.row.code}}" }, { code: null }],
  ["is empty", { code: "{{trigger.row.code}}" }, { code: "" }],
  ["is missing in a longer text", { title: "Parcel {{trigger.row.code}}" }, { code: null }],
  ["was never given", {}, { code: "1Z" }],
])("does not upsert a row when the match value %s", ([, matchOn, mail]) =>
  Effect.gen(function* () {
    const existing = [
      { code: "2Z", title: "Mine" },
      { code: null, title: "Parcel " },
      { code: "", title: "Empty" },
    ];
    const before = yield* insertRows("parcel", existing);
    const [execute] = yield* runsForMails(upsertParcel(matchOn), [mail]);
    assert(execute);

    expect(yield* Effect.flip(execute)).toBeInstanceOf(NonRetryableJobError);

    expect(yield* listRows("parcel")).toStrictEqual(before);
  }).pipe(Effect.provide(Db.layer)),
);

it.effect("upserts one row for runs at the same time with the same match value", () =>
  Effect.gen(function* () {
    const step = upsertParcel({ code: "{{trigger.row.code}}" });
    const runs = yield* runsForMails(step, [{ code: "1Z" }, { code: "1Z" }]);

    yield* Effect.all(runs, { concurrency: "unbounded" });

    expect(yield* listRows("parcel")).toMatchObject([{ id: 1, code: "1Z" }]);
  }).pipe(Effect.provide(Db.layer)),
);
