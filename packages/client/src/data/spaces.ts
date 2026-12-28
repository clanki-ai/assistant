import * as Effect from "effect/Effect";

import {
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

export const reloadSpaces = reload(spacesQuery());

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

const showMember = (spaceId: string, member: Member) =>
  update(spacesQuery(), (spaces) =>
    spaces.map((space) =>
      space.id === spaceId
        ? { ...space, members: [...space.members.filter(({ id }) => id !== member.id), member] }
        : space,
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
