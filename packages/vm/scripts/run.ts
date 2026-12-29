/** Runs a program in the VM, to try it: `pnpm --filter @clanki/vm run-in-vm uname -a`. */
import { getClankiHome, getVmFolder, loadCheckoutHome } from "@clanki/home";
import * as Effect from "effect/Effect";

import { Vm } from "../src/index.ts";

const [program, ...args] = process.argv.slice(2);
if (!program) {
  throw new Error("Which program?");
}
loadCheckoutHome();
const { exitCode, stdout, stderr } = await Vm.use((vm) => vm.run(program, args)).pipe(
  Effect.provide(
    Vm.layer({ getFolder: () => getVmFolder(getClankiHome()), onError: console.error }),
  ),
  Effect.runPromise,
);
process.stdout.write(stdout);
process.stderr.write(stderr);
process.exitCode = exitCode;
