import { randomUUID } from "node:crypto";

import { and, asc, desc, eq, gt, inArray, isNotNull } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { AppError } from "@clanki/contracts/errors";
import type { InviteNeed, Member } from "@clanki/contracts/spaces/types";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { oneTimeLinks, sessions, spaceMembers, spaces } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import { announceEnd } from "#/lib/auth/session-end.ts";
import { getLastUse, type Guest } from "#/lib/auth/sessions.ts";
import { isConnectOn } from "#/lib/connect/devices.ts";
import { createInviteLink, requireRoomForDevice } from "#/lib/connect/link.ts";
import { getConnectState } from "#/lib/connect/service.ts";

class MemberNotFound extends AppError {
  readonly _tag = "MemberNotFound";

  constructor() {
    super("This person is not in the space any more", "member_not_found", 404);
  }
}

class InviteNeedsConnect extends AppError {
  readonly _tag = "InviteNeedsConnect";

  constructor() {
    super(
      "Turn on Connect first. Without it, others cannot reach your Clanki.",
      "connect_off",
      409,
    );
  }
}

const requireConnect = Effect.gen(function* () {
  if (!(yield* isConnectOn)) {
    return yield* Effect.fail(new InviteNeedsConnect());
  }
});

/** Without the account that the relay may require, a link would lead nowhere. */
export const findInviteNeed = Effect.map(getConnectState, ({ isOn, account }): InviteNeed => {
  if (!isOn) {
    return "turn-on-connect";
  }
  return account === "missing" ? "sign-in-to-connect" : null;
});

/** Of all spaces, each with the ID of its space. */
export const listMembers = Effect.gen(function* () {
  const now = new Date(yield* Clock.currentTimeMillis);
  const [members, open, invites] = yield* query((db) =>
    db.batch([
      db.select().from(spaceMembers).orderBy(asc(spaceMembers.createdAt)),
      db
        .select({ memberId: sessions.memberId, expiresAt: sessions.expiresAt })
        .from(sessions)
        .where(and(isNotNull(sessions.memberId), gt(sessions.expiresAt, now)))
        .orderBy(desc(sessions.expiresAt)),
      db
        .select({ memberId: oneTimeLinks.memberId, expiresAt: oneTimeLinks.expiresAt })
        .from(oneTimeLinks)
        .where(and(isNotNull(oneTimeLinks.memberId), gt(oneTimeLinks.expiresAt, now))),
    ]),
  );
  return members.map(({ id, spaceId, name }) => {
    const session = open.find(({ memberId }) => memberId === id);
    const invite = invites.find(({ memberId }) => memberId === id);
    const member: Member = {
      id,
      name,
      lastUsedAt: session ? getLastUse(session.expiresAt) : null,
      invitedUntil: invite?.expiresAt ?? null,
    };
    return { spaceId, member };
  });
});

/** For the guest themselves. */
export const describeGuest = (memberId: string) =>
  Effect.map(
    query((db) =>
      db
        .select({ name: spaceMembers.name, space: spaces.name })
        .from(spaceMembers)
        .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
        .where(eq(spaceMembers.id, memberId)),
    ),
    (found) => found.at(0),
  );

const createInvite = Effect.fnUntraced(function* (memberId: string) {
  const guest = yield* describeGuest(memberId);
  if (!guest) {
    return yield* Effect.fail(new MemberNotFound());
  }
  const { href } = yield* createInviteLink(memberId, guest.space);
  yield* Effect.sync(() => announce([topics.spaces]));
  const found = (yield* listMembers).find(({ member }) => member.id === memberId);
  const { member } = found ?? (yield* Effect.fail(new MemberNotFound()));
  return { member, href };
});

/** Nobody is added when there can be no link for them. */
export const addMember = Effect.fnUntraced(function* (spaceId: string, name: string) {
  yield* requireConnect;
  yield* requireRoomForDevice;
  const id = randomUUID();
  yield* query((db) => db.insert(spaceMembers).values({ id, spaceId, name }));
  return yield* createInvite(id);
});

const isMember = ({ spaceId, memberId }: Guest) =>
  and(eq(spaceMembers.id, memberId), eq(spaceMembers.spaceId, spaceId));

/** Devices that they have connected before keep their access. */
export const inviteAgain = Effect.fnUntraced(function* (guest: Guest) {
  if ((yield* query((db) => db.$count(spaceMembers, isMember(guest)))) === 0) {
    return yield* Effect.fail(new MemberNotFound());
  }
  yield* requireConnect;
  yield* query((db) => db.delete(oneTimeLinks).where(eq(oneTimeLinks.memberId, guest.memberId)));
  return yield* createInvite(guest.memberId);
});

export const removeMember = Effect.fnUntraced(function* (guest: Guest) {
  // Before the member, with whom they would go without a word to what they have open.
  const [ended, removed] = yield* query(async (db) => {
    const ids = db.select({ id: spaceMembers.id }).from(spaceMembers).where(isMember(guest));
    const deleted = await db.batch([
      db.delete(sessions).where(inArray(sessions.memberId, ids)).returning({ id: sessions.id }),
      db.delete(spaceMembers).where(isMember(guest)).returning({ id: spaceMembers.id }),
    ]);
    announce([topics.spaces]);
    return deleted;
  });
  yield* Effect.forEach(ended, ({ id }) => announceEnd(id));
  if (removed.length === 0) {
    return yield* Effect.fail(new MemberNotFound());
  }
});
