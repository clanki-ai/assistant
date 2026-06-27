import { isLocalHostname } from "#/lib/auth-config.ts";

/**
 * Dev-only credentials for the one-click local sign-in. These exist purely to
 * remove the Google OAuth requirement from local development and are never wired
 * up in production builds (see {@link isDevAuthEnabled}).
 */
export const DEV_AUTH_EMAIL = "dev@local.test";
export const DEV_AUTH_PASSWORD = "dev-password-1234";
export const DEV_AUTH_NAME = "Dev User";

export const DEV_SIGNIN_REMOTE_D1_HINT =
  "Dev sign-in writes to local D1 only. Start the dev server with CLOUDFLARE_VITE_FORCE_LOCAL=true (see AGENTS.md).";

/**
 * Whether dev-only email/password sign-in should be wired up at all.
 *
 * `import.meta.env.DEV` is statically replaced at build time, so every branch
 * guarded by this helper is dead-code-eliminated from production bundles
 * (including `bun run build` / `bun run preview`).
 */
export function isDevAuthEnabled(isDev: boolean = import.meta.env.DEV): boolean {
  return isDev;
}

/**
 * Runtime gate for the dev sign-in server function and UI: requires dev mode, a
 * local hostname, and a local D1 binding. Defense-in-depth on top of the
 * build-time {@link isDevAuthEnabled} stripping.
 */
export function isDevSignInAllowed(isDev: boolean, hostname: string, isLocalD1: boolean): boolean {
  return isDevAuthEnabled(isDev) && isLocalHostname(hostname) && isLocalD1;
}
