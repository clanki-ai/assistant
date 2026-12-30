import { easFor } from "./eas.ts";

/**
 * Builds the app on this Mac and sends it to TestFlight. EAS looks after the signing and the build
 * number, and uploads the finished app to Apple. The README says what to do once before this works.
 */
const eas = easFor("release");
const app = await eas.build("production", "Clanki.ipa");
const profile = ["--platform", "ios", "--profile", "production"];
eas.run("Sending the app to TestFlight", ["submit", ...profile, "--path", app]);
process.stdout.write("\nApple now checks the app. It appears in TestFlight in about 15 minutes.\n");
