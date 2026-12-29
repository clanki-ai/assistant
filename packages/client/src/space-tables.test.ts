import { expect, it } from "vite-plus/test";

import { PLAIN_ICON } from "@clanki/contracts/apps/icon";

import { describeApp, describeMoves, joinReaders } from "./space-tables.ts";

const chores = {
  slug: "chores",
  name: "Chores",
  icon: PLAIN_ICON,
  tables: ["chore", "person", "phone_call"],
};
const diary = { slug: "diary", name: "Diary", icon: PLAIN_ICON, tables: [] };
const home = { id: "home", name: "Home", tables: ["chore"], apps: [chores, diary], members: [] };
const work = { ...home, id: "work", name: "Work", tables: ["person"], apps: [] };

it("says what guests see through an app, and what they miss", () => {
  expect(describeApp(chores, home, home)).toBe(
    "Guests can see all of Chore. Chores also uses Person and Phone call, which guests cannot see yet.",
  );
  expect(describeApp({ ...chores, tables: ["chore"] }, home, home)).toBe(
    "Guests can see all of Chore.",
  );
});

it("says what an app reads before it is shared", () => {
  expect(describeApp(chores, work, undefined)).toBe("Can read Chore, Person and Phone call.");
  expect(describeApp(diary, work, undefined)).toBe("Cannot read any data.");
});

it("warns only about tables that leave another space", () => {
  expect(describeMoves(["chore", "person", "phone_call"], home, [home, work])).toBe(
    "Person will move here from Work. Guests there will no longer see that data.",
  );
  expect(describeMoves(["chore", "phone_call"], home, [home, work])).toBeNull();
});

it("names the apps in the space that need a table", () => {
  expect(joinReaders("chore", home)).toBe("Chores");
  expect(joinReaders("chore", work)).toBe("");
});
