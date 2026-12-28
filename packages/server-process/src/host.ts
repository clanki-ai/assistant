import { pathToFileURL } from "node:url";

/** The parent has closed the channel or died, and this process would outlive it. */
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
