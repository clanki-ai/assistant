/**
 * Every app and website can open `ai.clanki.app://` links. No screen needs that yet, so they only
 * open the app. A link to a screen that does not exist would crash a release build.
 */
export function redirectSystemPath(): null {
  return null;
}
