import * as Effect from "effect/Effect";

import {
  inviteNeedApi,
  spaceApi,
  spaceAppApi,
  spaceInviteApi,
  spaceMemberApi,
  spaceMembersApi,
  spacesApi,
  spaceTableApi,
} from "@clanki/contracts/api/endpoints";
import type { Member, Space } from "@clanki/contracts/spaces/types";

import { defineQuery, reload, show, update } from "../cache.ts";
import { request } from "../request.ts";

/** What the owner shares, and with whom. The server refuses all of this to a guest. */
export const spacesQuery = defineQuery(() => ({ load: request(spacesApi, "GET") }));

/** What the owner has to do before they can invite anybody. */
export const inviteNeedQuery = defineQuery(() => ({ load: request(inviteNeedApi, "GET") }));

export const reloadSpaces = reload(spacesQuery());
export const reloadInviteNeed = reload(inviteNeedQuery());

const showSpaces = (spaces: readonly Space[]) => show(spacesQuery(), spaces);

export const createSpace = (name: string) =>
  request(spacesApi, "POST", { body: { name } }).pipe(
    Effect.tap((space) => update(spacesQuery(), (spaces) => [...spaces, space])),
  );

export const renameSpace = ({ id, name }: { id: string; name: string }) =>
  request(spaceApi, "PATCH", { params: { id }, body: { name } }).pipe(Effect.tap(showSpaces));

/** Its members lose their access. Its tables and apps stay. */
export const deleteSpace = (id: string) =>
  request(spaceApi, "DELETE", { params: { id } }).pipe(Effect.tap(showSpaces));

/** Takes the table out of the space that it was in. */
export const shareTable = (params: { id: string; entity: string }) =>
  request(spaceTableApi, "PUT", { params }).pipe(Effect.tap(showSpaces));

export const unshareTable = (params: { id: string; entity: string }) =>
  request(spaceTableApi, "DELETE", { params }).pipe(Effect.tap(showSpaces));

/** Takes the app out of the space that it was in. */
export const shareApp = (params: { id: string; slug: string }) =>
  request(spaceAppApi, "PUT", { params }).pipe(Effect.tap(showSpaces));

export const unshareApp = (params: { id: string; slug: string }) =>
  request(spaceAppApi, "DELETE", { params }).pipe(Effect.tap(showSpaces));

const putMember = (members: readonly Member[], member: Member) =>
  members.some(({ id }) => id === member.id)
    ? members.map((other) => (other.id === member.id ? member : other))
    : [...members, member];

const showMember = (spaceId: string, member: Member) =>
  update(spacesQuery(), (spaces) =>
    spaces.map((space) =>
      space.id === spaceId ? { ...space, members: putMember(space.members, member) } : space,
    ),
  );

/** The answer has the link to send to them, which nothing gives again. */
export const addMember = ({ id, name }: { id: string; name: string }) =>
  request(spaceMembersApi, "POST", { params: { id }, body: { name } }).pipe(
    Effect.tap(({ member }) => showMember(id, member)),
  );

/** Makes another link, for when the one before ran out or for another device. */
export const inviteAgain = (params: { id: string; memberId: string }) =>
  request(spaceInviteApi, "POST", { params }).pipe(
    Effect.tap(({ member }) => showMember(params.id, member)),
  );

export const removeMember = (params: { id: string; memberId: string }) =>
  request(spaceMemberApi, "DELETE", { params }).pipe(Effect.tap(showSpaces));
