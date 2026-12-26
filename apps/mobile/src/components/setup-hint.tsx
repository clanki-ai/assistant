import { BodyText } from "#/components/body-text.tsx";

/** For errors that the user can only fix in the settings of Clanki, which this app does not have. */
export function SetupHint() {
  return <BodyText isMuted>You can solve this in Clanki on your computer.</BodyText>;
}
