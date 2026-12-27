import { easFor } from "./eas.ts";

/**
 * Builds the development app on this Mac and uploads it to expo.dev, which prints a link to install
 * it from. The README says what to do once before this works.
 */
const eas = easFor("development");
const app = eas.build("development", "Clanki-dev.ipa");
eas.run("The upload", ["upload", "--platform", "ios", "--build-path", app]);
process.stdout.write("\nOpen the link on your iPhone and tap Install.\n");
