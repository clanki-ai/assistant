import { env } from "cloudflare:workers";

type AuthEnv = {
  googleClientId: string;
  googleClientSecret: string;
  sessionSecret: string;
  appOrigin: string;
};

function readEnvString(key: string): string | undefined {
  const workerEnv = env as unknown as Record<string, string | undefined>;
  return workerEnv[key] ?? process.env[key];
}

export function getAuthEnv(): AuthEnv {
  const googleClientId = readEnvString("GOOGLE_CLIENT_ID");
  const googleClientSecret = readEnvString("GOOGLE_CLIENT_SECRET");
  const sessionSecret = readEnvString("SESSION_SECRET");
  const appOrigin = readEnvString("APP_ORIGIN") ?? "http://localhost:3000";

  if (!googleClientId || !googleClientSecret || !sessionSecret) {
    throw new Error(
      "Missing auth configuration. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and SESSION_SECRET.",
    );
  }

  if (sessionSecret.length < 32) {
    throw new Error("SESSION_SECRET must be at least 32 characters.");
  }

  return {
    googleClientId,
    googleClientSecret,
    sessionSecret,
    appOrigin: appOrigin.replace(/\/$/, ""),
  };
}

export function getGoogleRedirectUri() {
  return `${getAuthEnv().appOrigin}/api/auth/google/callback`;
}
