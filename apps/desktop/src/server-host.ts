import { pathToFileURL } from "node:url";

/**
 * Runs the server in a child process of the desktop app. The channel to the app doubles as a
 * lifeline: when the app closes it, or dies in any way, the server shuts down as if it was asked to.
 */
process.once("disconnect", () => {
  if (!process.emit("SIGTERM", "SIGTERM")) {
    process.exit();
  }
});

const [, , entry] = process.argv;
if (!entry) {
  throw new Error("Missing the path of the server");
}

await import(pathToFileURL(entry).href);
process.send?.("ready");
