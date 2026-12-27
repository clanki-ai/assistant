import { appendFileSync } from "node:fs";

import { easFor } from "./eas.ts";

/**
 * Builds the development app on this Mac, uploads it to expo.dev, and prints a link to install it
 * from. The README says what to do once before this works.
 */
const eas = easFor("development");
const app = eas.build("development", "Clanki-dev.ipa");
process.stdout.write("\nUploading the app to expo.dev.\n");
const link = eas.upload(app);
process.stdout.write(`\nOpen this link on your iPhone and tap Install:\n${link}\n`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `link=${link}\n`);
}
