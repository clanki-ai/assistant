-- `user`, `session` and `account` are of Better Auth, which needs these names. They have no columns
-- for what we do not keep: pictures, IP addresses, browsers and the tokens of Apple and Google.
CREATE TABLE "user" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "email" TEXT NOT NULL UNIQUE,
  "emailVerified" INTEGER NOT NULL,
  -- Always empty, but Better Auth requires it.
  "name" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL
);

CREATE TABLE "session" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "token" TEXT NOT NULL UNIQUE,
  "userId" TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "expiresAt" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL
);
CREATE INDEX "session_userId" ON "session" ("userId");

-- Which Apple or Google account belongs to which user.
CREATE TABLE "account" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "providerId" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL,
  UNIQUE ("providerId", "accountId")
);
CREATE INDEX "account_userId" ON "account" ("userId");

-- The keys make it one server per account, and one account per server.
CREATE TABLE "server" (
  "user_id" TEXT NOT NULL PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  "server_id" TEXT NOT NULL UNIQUE,
  "connected_at" INTEGER NOT NULL
);

-- What a server has to sign. Each works once.
CREATE TABLE "challenge" (
  "nonce" TEXT NOT NULL PRIMARY KEY,
  "expires_at" INTEGER NOT NULL
);

-- Servers that wait until someone confirms them.
CREATE TABLE "request" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "server_id" TEXT NOT NULL UNIQUE,
  "code" TEXT NOT NULL,
  "expires_at" INTEGER NOT NULL
);
