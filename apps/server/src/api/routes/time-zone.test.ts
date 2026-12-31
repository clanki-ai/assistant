import { readFileSync, writeFileSync } from "node:fs";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { runEffect, stopServices } from "#/lib/services.ts";
import { applyTimeZone } from "#/lib/time-zone.ts";
import { callApi } from "#/test/api.ts";
import { setUpTestHome } from "#/test/home.ts";
import { testSession } from "#/test/session.ts";
import { timeZoneNameSchema } from "@clanki/contracts/api/time-zone";
import { setUpTestDatabase } from "@clanki/db/testing";

import { timeZoneChoicesRoute, timeZoneRoute } from "./time-zone.ts";

vi.mock(import("#/lib/auth/index.ts"), async (importOriginal) => ({
  ...(await importOriginal()),
  getSessionFromRequest: () => Effect.succeed(testSession),
}));
const { settingsFile } = setUpTestHome();
setUpTestDatabase();

const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
const choose = (chosen: string | null) => callApi(timeZoneRoute, "PUT", { body: { chosen } });
const load = async (): Promise<unknown> => (await callApi(timeZoneRoute, "GET")).json();
const getHour = () => new Date("2026-07-01T11:10Z").getHours();

afterEach(async () => {
  await choose(null);
  await stopServices();
});

it("uses the time zone that the owner chose, until they go back to that of the computer", async () => {
  const hour = getHour();
  await choose("Asia/Tokyo");
  expect(getHour()).toBe(20);
  expect(await load()).toMatchObject({ data: { chosen: "Asia/Tokyo", automatic: own } });

  await choose(null);
  expect(getHour()).toBe(hour);
  expect(await load()).toMatchObject({ data: { chosen: null, automatic: own } });
});

it("uses it again after a restart", async () => {
  writeFileSync(settingsFile, JSON.stringify({ timeZone: "Asia/Tokyo" }));
  await runEffect(applyTimeZone);
  expect(getHour()).toBe(20);
});

it.each(["Mars/Olympus", "+02:00", ""])("refuses %j and keeps the one before", async (name) => {
  await choose("Asia/Tokyo");
  expect((await choose(name)).status).toBe(400);
  expect(getHour()).toBe(20);
  expect(readFileSync(settingsFile, "utf8")).toContain("Asia/Tokyo");
});

it("offers only time zones that it accepts", async () => {
  const { data } = Schema.decodeUnknownSync(
    Schema.Struct({ data: Schema.Array(timeZoneNameSchema) }),
  )(await (await callApi(timeZoneChoicesRoute, "GET")).json());
  expect(data).toStrictEqual(expect.arrayContaining(["Europe/Amsterdam", "UTC"]));
});
