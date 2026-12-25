import { pathToFileURL } from "node:url";

/**
 * Runs a server in a child process: `server-host.ts <script> [arguments]`. The channel to the parent
 * doubles as a lifeline: when the parent closes it, or dies in any way, the server shuts down as if
 * it was asked to.
 */
process.once("disconnect", () => {
  if (!process.emit("SIGTERM", "SIGTERM")) {
    process.exit();
  }
});

// The script finds its own arguments where it expects them.
process.argv.splice(1, 1);
const [, entry] = process.argv;
if (!entry) {
  throw new Error("Missing the path of the server");
}

await import(pathToFileURL(entry).href);
process.send?.("ready");
