/** Reads a page in the VM, to try it: `pnpm --filter @clanki/vm read-page https://example.com`. */
import { getClankiHome, getVmFolder, loadCheckoutHome } from "@clanki/home";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";

import { Vm } from "../src/index.ts";
import { readPage } from "../src/read-page.ts";

loadCheckoutHome();
const pages = Effect.forEach(
  process.argv.slice(2),
  (address) =>
    Effect.map(Effect.timed(Effect.result(readPage(address))), ([time, page]) => ({
      address,
      time: String(time),
      page: Result.isSuccess(page) ? page.success : page.failure.message,
    })),
  { concurrency: "unbounded" },
);
const results = await pages.pipe(
  Effect.provide(
    Vm.layer({ getFolder: () => getVmFolder(getClankiHome()), onError: console.error }),
  ),
  Effect.runPromise,
);
console.log(JSON.stringify(results, null, 2));
