import { expect, it } from "vite-plus/test";

import { getTimeHeading } from "./message-times.ts";

const now = new Date(2026, 11, 30, 12);
const at = (day: number, hours: number, minutes = 0) => ({
  createdAt: new Date(2026, 11, day, hours, minutes),
});

it("shows the time above the first message, after a pause and on a new day", () => {
  expect(getTimeHeading(at(30, 9), undefined, now)).toMatch(/^Today at /);
  expect(getTimeHeading(at(30, 9, 59), at(30, 9), now)).toBeNull();
  expect(getTimeHeading(at(30, 10), at(30, 9), now)).toMatch(/^Today at /);
  expect(getTimeHeading(at(29, 0, 5), at(28, 23, 55), now)).toMatch(/^Yesterday at /);
});

it("shows nothing above a message of an older server", () => {
  expect(getTimeHeading({}, undefined, now)).toBeNull();
});
