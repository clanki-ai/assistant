import { randomUUID } from "node:crypto";

import { and, asc, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { AppError } from "@clanki/contracts/errors";
import type { InviteNeed, Member } from "@clanki/contracts/spaces/types";
import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import { spaceMembers, spaces } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

import {
  closeStreamsOfRemovedMembers,
  listGuestAccess,
  withdrawInvites,
} from "#/lib/auth/index.ts";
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
  const members = yield* query((db) =>
    db.select().from(spaceMembers).orderBy(asc(spaceMembers.createdAt)),
  );
  const { lastUsedAt, invitedUntil } = yield* listGuestAccess;
  return members.map(({ id, spaceId, name }) => {
    const member: Member = {
      id,
      name,
      lastUsedAt: lastUsedAt.get(id) ?? null,
      invitedUntil: invitedUntil.get(id) ?? null,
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

type MemberOfSpace = { spaceId: string; memberId: string };

const isMember = ({ spaceId, memberId }: MemberOfSpace) =>
  and(eq(spaceMembers.id, memberId), eq(spaceMembers.spaceId, spaceId));

/** Devices that they have connected before keep their access. */
export const inviteAgain = Effect.fnUntraced(function* (guest: MemberOfSpace) {
  if ((yield* query((db) => db.$count(spaceMembers, isMember(guest)))) === 0) {
    return yield* Effect.fail(new MemberNotFound());
  }
  yield* requireConnect;
  yield* withdrawInvites(guest.memberId);
  return yield* createInvite(guest.memberId);
});

/** They lose their access. */
export const removeMember = Effect.fnUntraced(function* (guest: MemberOfSpace) {
  const removed = yield* query(async (db) => {
    const deleted = await db
      .delete(spaceMembers)
      .where(isMember(guest))
      .returning({ id: spaceMembers.id });
    announce([topics.spaces]);
    return deleted;
  });
  if (removed.length === 0) {
    return yield* Effect.fail(new MemberNotFound());
  }
  yield* closeStreamsOfRemovedMembers;
});
