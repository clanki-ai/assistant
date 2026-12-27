import { sep } from "node:path";

/** Not the portless proxy, which all worktrees share. */
const SERVER_COMMAND = new RegExp(
  String.raw`^\S*node (?:-\S+ )*(?:\S*/server-host\.ts )?` +
    String.raw`(?:\S*portless/dist/cli\.js run |\S*vite-plus/\S+ (?:dev|preview|test)\b|\S*apps/server/bin/(?:start|dev)\.ts\b)`,
);
/** Not its helper processes, which end with it. */
const DESKTOP_PROGRAM = /^node_modules\/\S*\/electron\/dist\/\S*[Ee]lectron (?!Helper)/;

/** Not a process that only mentions their paths, such as a search or a shell. */
export function isServerOf(
  worktree: string,
  command: string,
  getWorkingDirectory: () => string | null,
): boolean {
  const root = worktree + sep;
  if (command.startsWith(root) && DESKTOP_PROGRAM.test(command.slice(root.length))) {
    return true;
  }
  // Without the path of the worktree, which may contain spaces.
  return (
    SERVER_COMMAND.test(command.replaceAll(root, "")) &&
    `${getWorkingDirectory() ?? ""}${sep}`.startsWith(root)
  );
}
