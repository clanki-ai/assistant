import * as Base64Url from "effect/encoding/Base64Url";
import * as Schema from "effect/Schema";

import {
  accountChallengeSchema,
  accountEmailSchema,
  accountProofSchema,
  accountProofText,
  accountRequestSchema,
  type AccountAction,
} from "@clanki/contracts/connect/account";
import { readProof } from "@clanki/contracts/connect/proof";
import { parseOrNull } from "@clanki/contracts/parse";

import type { Env, User } from "./auth.ts";

const CHALLENGE_LIFETIME_MS = 60_000;
const REQUEST_LIFETIME_MS = 10 * 60_000;
/** 32 of them, without the ones that look alike. */
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const serverRowSchema = Schema.Struct({ server_id: Schema.String, connected_at: Schema.Int });
const requestRowSchema = Schema.Struct({ server_id: Schema.String, code: Schema.String });
const serverIdRowSchema = Schema.Struct({ server_id: Schema.String });
const emailRowSchema = Schema.Struct({ email: Schema.String });

const createToken = () => Base64Url.encode(crypto.getRandomValues(new Uint8Array(32)));

function createCode() {
  const letters = Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) =>
    CODE_LETTERS.charAt(byte % CODE_LETTERS.length),
  );
  return `${letters.slice(0, 3).join("")}-${letters.slice(3).join("")}`;
}

export async function hasServer({ DB }: Env, serverId: string) {
  const row = await DB.prepare("SELECT 1 FROM server WHERE server_id = ?").bind(serverId).first();
  return row !== null;
}

export async function findServer({ DB }: Env, user: User) {
  const row = await DB.prepare("SELECT server_id, connected_at FROM server WHERE user_id = ?")
    .bind(user.id)
    .first();
  return row && Schema.decodeUnknownSync(serverRowSchema)(row);
}

export async function findRequest({ DB }: Env, id: string) {
  const row = await DB.prepare(
    "SELECT server_id, code FROM request WHERE id = ? AND expires_at > ?",
  )
    .bind(id, Date.now())
    .first();
  return row && Schema.decodeUnknownSync(requestRowSchema)(row);
}

/** Without this, their open connections would go on. */
async function endConnections({ SERVERS }: Env, removed: D1Result | undefined) {
  const rows = Schema.decodeUnknownSync(Schema.Array(serverIdRowSchema))(removed?.results);
  await Promise.all(rows.map((row) => SERVERS.getByName(row.server_id).endAccount()));
}

/** Replaces the server that the account had, and takes this one from any other account. */
export async function connectServer(env: Env, user: User, requestId: string) {
  const { DB } = env;
  const now = Date.now();
  const [replaced, connected] = await DB.batch([
    DB.prepare(
      `SELECT server_id FROM server
       WHERE user_id = ? AND server_id NOT IN (SELECT server_id FROM request WHERE id = ?)`,
    ).bind(user.id, requestId),
    DB.prepare(
      `INSERT OR REPLACE INTO server (user_id, server_id, connected_at)
       SELECT ?, server_id, ? FROM request WHERE id = ? AND expires_at > ?`,
    ).bind(user.id, now, requestId, now),
    DB.prepare("DELETE FROM request WHERE id = ?").bind(requestId),
  ]);
  if (connected === undefined || connected.meta.changes === 0) {
    return false;
  }
  await endConnections(env, replaced);
  return true;
}

export async function disconnectServer(env: Env, user: User) {
  const removed = await env.DB.prepare("DELETE FROM server WHERE user_id = ? RETURNING server_id")
    .bind(user.id)
    .run();
  await endConnections(env, removed);
}

/** The database deletes what else belongs to the user with it. */
export async function deleteUser(env: Env, user: User) {
  const [removed] = await env.DB.batch([
    env.DB.prepare("DELETE FROM server WHERE user_id = ? RETURNING server_id").bind(user.id),
    env.DB.prepare(`DELETE FROM "user" WHERE id = ?`).bind(user.id),
  ]);
  await endConnections(env, removed);
}

export async function deleteExpired({ DB }: Env) {
  const now = Date.now();
  await DB.batch([
    DB.prepare("DELETE FROM challenge WHERE expires_at <= ?").bind(now),
    DB.prepare("DELETE FROM request WHERE expires_at <= ?").bind(now),
    DB.prepare("DELETE FROM session WHERE expiresAt <= ?").bind(new Date(now).toISOString()),
  ]);
}

export async function answerChallenge({ DB }: Env) {
  const nonce = createToken();
  await DB.prepare("INSERT INTO challenge (nonce, expires_at) VALUES (?, ?)")
    .bind(nonce, Date.now() + CHALLENGE_LIFETIME_MS)
    .run();
  return Response.json(Schema.encodeSync(accountChallengeSchema)({ nonce }));
}

export async function answerServer(env: Env, action: AccountAction, request: Request) {
  const serverId = await readServerId(env, action, await request.text());
  if (serverId === null) {
    return new Response(null, { status: 403 });
  }
  if (action === "request") {
    return createRequest(env, serverId);
  }
  if (action === "disconnect") {
    const removed = await env.DB.prepare(
      "DELETE FROM server WHERE server_id = ? RETURNING server_id",
    )
      .bind(serverId)
      .run();
    await endConnections(env, removed);
    return new Response(null, { status: 204 });
  }
  const row = await env.DB.prepare(
    `SELECT email FROM "user" JOIN server ON server.user_id = "user".id WHERE server_id = ?`,
  )
    .bind(serverId)
    .first();
  const email = row && Schema.decodeUnknownSync(emailRowSchema)(row).email;
  return Response.json(Schema.encodeSync(accountEmailSchema)({ email }));
}

/** Null unless the server has the key of the ID and signed a challenge that was not used before. */
async function readServerId({ DB }: Env, action: AccountAction, body: string) {
  const proof = parseOrNull(Schema.fromJsonString(accountProofSchema), body);
  if (!proof) {
    return null;
  }
  const challenge = await DB.prepare(
    "DELETE FROM challenge WHERE nonce = ? AND expires_at > ? RETURNING nonce",
  )
    .bind(proof.nonce, Date.now())
    .first();
  return challenge && readProof(proof, accountProofText(action, proof.nonce));
}

async function createRequest({ DB, ORIGIN }: Env, serverId: string) {
  const id = createToken();
  const code = createCode();
  const expiresAt = new Date(Date.now() + REQUEST_LIFETIME_MS);
  // Replaces the previous request of this server, so that only the last code counts.
  await DB.prepare(
    "INSERT OR REPLACE INTO request (id, server_id, code, expires_at) VALUES (?, ?, ?, ?)",
  )
    .bind(id, serverId, code, expiresAt.getTime())
    .run();
  const url = `${ORIGIN}/connect/${id}`;
  return Response.json(Schema.encodeSync(accountRequestSchema)({ url, code, expiresAt }));
}
