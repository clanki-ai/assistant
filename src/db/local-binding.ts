/**
 * Wrangler marks remote D1 bindings with `remoteProxyConnectionString` during
 * local dev (see wrangler's `d1DatabaseEntry`). Real deployed D1 bindings never
 * carry this field — but dev sign-in is already build-gated off production, so
 * this helper is only consulted on the dev/local path.
 */

/**
 * Returns true when the active D1 binding targets the local SQLite simulation.
 *
 * `CLOUDFLARE_VITE_FORCE_LOCAL=true` (set by the Cloudflare Vite plugin's
 * `--local` flag or manually) is treated as an explicit local-DB signal and
 * short-circuits the binding inspection.
 */
export function isLocalD1BindingMeta(
  binding: unknown,
  forceLocalEnv = process.env.CLOUDFLARE_VITE_FORCE_LOCAL,
): boolean {
  if (forceLocalEnv === "true") {
    return true;
  }

  if (
    typeof binding === "object" &&
    binding !== null &&
    "remoteProxyConnectionString" in binding &&
    binding.remoteProxyConnectionString !== undefined
  ) {
    return false;
  }

  return true;
}
