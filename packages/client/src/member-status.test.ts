import { expect, it } from "vite-plus/test";

import { describeMember } from "./member-status.ts";

const date = new Date("2026-06-15T12:00:00.000Z");

it.each([
  { lastUsedAt: null, invitedUntil: date, says: /^Not connected · Link works until .*2026/ },
  { lastUsedAt: null, invitedUntil: null, says: /^Not connected · Needs a new link$/ },
  { lastUsedAt: date, invitedUntil: null, says: /^Connected · Last used [^·]*2026$/ },
  { lastUsedAt: date, invitedUntil: date, says: /^Connected · Last used .* · Link works until / },
])("says whether a person can get in: $says", ({ says, ...member }) => {
  expect(describeMember(member)).toMatch(says);
});
