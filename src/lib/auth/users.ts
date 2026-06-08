import { eq } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { users } from "#/db/schema.ts";

import type { AuthUser } from "#/lib/auth/types.ts";

export type GoogleProfile = {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
};

function toAuthUser(user: typeof users.$inferSelect): AuthUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    avatarUrl: user.avatarUrl,
  };
}

export async function findUserById(userId: number) {
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return user ? toAuthUser(user) : null;
}

export async function upsertGoogleUser(profile: GoogleProfile) {
  const db = getDb();
  const [existing] = await db.select().from(users).where(eq(users.googleSub, profile.sub)).limit(1);

  if (existing) {
    const [updated] = await db
      .update(users)
      .set({
        email: profile.email,
        name: profile.name ?? null,
        avatarUrl: profile.picture ?? null,
      })
      .where(eq(users.id, existing.id))
      .returning();

    return toAuthUser(updated);
  }

  const [created] = await db
    .insert(users)
    .values({
      googleSub: profile.sub,
      email: profile.email,
      name: profile.name ?? null,
      avatarUrl: profile.picture ?? null,
    })
    .returning();

  return toAuthUser(created);
}
