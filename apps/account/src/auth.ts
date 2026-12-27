import { betterAuth, type BetterAuthOptions } from "better-auth";
import { importPKCS8, SignJWT } from "jose";

export type Env = Cloudflare.Env;

const AUTH_PATH = "/api/auth";
export const CALLBACK_PATHS = [`${AUTH_PATH}/callback/google`, `${AUTH_PATH}/callback/apple`];

function readGoogle({ GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret }: Env) {
  return clientId && clientSecret
    ? {
        clientId,
        clientSecret,
        disableDefaultScope: true,
        scope: ["openid", "email"],
        prompt: "select_account" as const,
      }
    : null;
}

function readApple(env: Env) {
  const {
    APPLE_CLIENT_ID: clientId,
    APPLE_TEAM_ID: teamId,
    APPLE_KEY_ID: keyId,
    APPLE_PRIVATE_KEY: privateKey,
  } = env;
  return clientId && teamId && keyId && privateKey ? { clientId, teamId, keyId, privateKey } : null;
}

/** Apple wants a new one at least every half year, so it is made on the spot from the key. */
async function signAppleSecret({
  clientId,
  teamId,
  keyId,
  privateKey,
}: NonNullable<ReturnType<typeof readApple>>) {
  return new SignJWT()
    .setProtectedHeader({ alg: "ES256", kid: keyId })
    .setIssuer(teamId)
    .setSubject(clientId)
    .setAudience("https://appleid.apple.com")
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(await importPKCS8(privateKey, "ES256"));
}

const providers = [
  { id: "apple", label: "Continue with Apple", isSetUp: (env: Env) => readApple(env) !== null },
  { id: "google", label: "Continue with Google", isSetUp: (env: Env) => readGoogle(env) !== null },
] as const;

export const listProviders = (env: Env) => providers.filter(({ isSetUp }) => isSetUp(env));

const changeTo = <Data>(data: Data) => Promise.resolve({ data });

export function getAuthOptions(env: Env) {
  const secret = env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET needs at least 32 characters");
  }
  const google = readGoogle(env);
  const apple = readApple(env);
  return {
    baseURL: env.ORIGIN,
    basePath: AUTH_PATH,
    secret,
    database: env.DB,
    socialProviders: {
      ...(google && { google }),
      ...(apple && {
        apple: async () => ({
          clientId: apple.clientId,
          clientSecret: await signAppleSecret(apple),
          disableDefaultScope: true,
          scope: ["email"],
        }),
      }),
    },
    // Apple sends its answer as a form from its own page.
    trustedOrigins: ["https://appleid.apple.com"],
    onAPIError: { errorURL: `${env.ORIGIN}/` },
    // Nothing is stored for a sign-in that is never finished.
    account: { storeStateStrategy: "cookie", updateAccountOnSignIn: false },
    session: { disableSessionRefresh: true },
    // The database has no columns for these, which Better Auth would report.
    advanced: { database: { validateSchema: false } },
    databaseHooks: {
      user: { create: { before: () => changeTo({ name: "", image: undefined }) } },
      session: {
        create: { before: () => changeTo({ ipAddress: undefined, userAgent: undefined }) },
      },
      account: {
        create: {
          before: () =>
            changeTo({
              accessToken: undefined,
              refreshToken: undefined,
              idToken: undefined,
              accessTokenExpiresAt: undefined,
              refreshTokenExpiresAt: undefined,
              scope: undefined,
            }),
        },
      },
    },
    // It writes email addresses.
    logger: { disabled: true },
    telemetry: { enabled: false },
  } satisfies BetterAuthOptions;
}

export const createAuth = (env: Env) => betterAuth(getAuthOptions(env));

export async function findUser(env: Env, headers: Headers) {
  const session = await createAuth(env).api.getSession({ headers });
  return session && { id: session.user.id, email: session.user.email };
}
export type User = NonNullable<Awaited<ReturnType<typeof findUser>>>;
