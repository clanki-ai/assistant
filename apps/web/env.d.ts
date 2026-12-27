interface ImportMetaEnv {
  readonly VITE_SENTRY_DSN?: string;
  readonly VITE_SENTRY_RELEASE?: string;
}

/** Made by the build, from `licenses.ts`. `src/lib/licenses.ts` has its shape. */
declare module "virtual:licenses" {
  const licenses: unknown;
  export default licenses;
}
