import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { parseArgs } from "node:util";

/**
 * Publishes screenshots for a pull request and prints the Markdown that shows them. GitHub has no
 * API to upload images, so they are commits on a branch of their own that is never merged. The
 * links name the commit, so later screenshots do not change those of an earlier description.
 */
const USAGE = `Usage: pnpm --silent pr-screenshots [--before "Label=image"]... [--after "Label=image"]...

Images with the same label share a row. Leave out --before for a new screen.`;
const BRANCH = "pr-screenshots";
const MAX_BYTES = 5 * 1024 * 1024;
/** How each type of file starts, read as latin1. */
const SIGNATURES: Record<string, RegExp> = {
  ".png": /^\u0089PNG\r\n/,
  ".jpg": /^\u00FF\u00D8\u00FF/,
  ".jpeg": /^\u00FF\u00D8\u00FF/,
  ".gif": /^GIF8[79]a/,
  ".webp": /^RIFF[^]{4}WEBP/,
};

type Images = Map<string, string>;

function git(args: string[], env: Record<string, string> = {}): string {
  const options = { encoding: "utf8", env: { ...process.env, ...env } } as const;
  return execFileSync("git", args, options).trim();
}

function readRepository(): string {
  const url = git(["remote", "get-url", "origin"]);
  const repository = /github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(url)?.[1];
  if (!repository) {
    throw new Error("The origin remote is not a GitHub repository.");
  }
  return repository;
}

/** Stores the images as git objects and returns their paths on the branch, by label. */
function storeImages(options: string[], folder: string): Images {
  const paths: Images = new Map();
  for (const option of options) {
    const [, label, file] = /^\s*([^=]*[^=\s])\s*=(.+)$/.exec(option) ?? [];
    if (!label || !file) {
      throw new Error(`"${option}" is not "Label=image".\n\n${USAGE}`);
    }
    if (paths.has(label)) {
      throw new Error(`"${label}" is used twice.`);
    }
    const extension = extname(file).toLowerCase();
    const content = readFileSync(file);
    if (!SIGNATURES[extension]?.test(content.toString("latin1", 0, 16))) {
      throw new Error(`${file} is not a png, jpg, gif or webp image.`);
    }
    if (content.length > MAX_BYTES) {
      throw new Error(`${file} is larger than ${MAX_BYTES / 1024 / 1024} MB.`);
    }
    const hash = git(["hash-object", "-w", "--no-filters", "--", file]);
    paths.set(label, `${folder}/${hash}${extension}`);
  }
  return paths;
}

/** Commits on top of the remote branch with an index of its own, and leaves the checkout alone. */
function publish(paths: string[], message: string): string {
  const temporary = mkdtempSync(join(tmpdir(), "pr-screenshots-"));
  const index = { GIT_INDEX_FILE: join(temporary, "index") };
  try {
    const [parent] = git(["ls-remote", "origin", `refs/heads/${BRANCH}`]).split(/\s/);
    if (parent) {
      git(["fetch", "--quiet", "--no-write-fetch-head", "origin", `refs/heads/${BRANCH}`]);
      git(["read-tree", parent], index);
    }
    for (const path of paths) {
      const hash = /([0-9a-f]+)\.\w+$/.exec(path)?.[1] ?? "";
      git(["update-index", "--add", "--cacheinfo", `100644,${hash},${path}`], index);
    }
    const tree = git(["write-tree"], index);
    const commit = git(["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", message]);
    git(["push", "--quiet", "origin", `${commit}:refs/heads/${BRANCH}`]);
    return commit;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function toMarkdown(before: Images, after: Images, baseUrl: string): string {
  const columns = [
    { title: "Before", images: before },
    { title: "After", images: after },
  ].filter(({ images }) => images.size > 0);
  const rows = [...new Set([...after.keys(), ...before.keys()])].map((label) => {
    const name = label.replaceAll(/[\\`*_[\]<>|]/g, String.raw`\$&`);
    const cells = columns.map(({ title, images }) => {
      const path = images
        .get(label)
        ?.split("/")
        .map((part) => encodeURIComponent(part))
        .join("/");
      return path ? `![${name}, ${title.toLowerCase()}](${baseUrl}/${path}?raw=true)` : "";
    });
    return [name, ...cells];
  });
  return [["", ...columns.map(({ title }) => title)], ["", ...columns].map(() => "---"), ...rows]
    .map((cells) => `| ${cells.join(" | ")} |`)
    .join("\n");
}

function main() {
  const { values } = parseArgs({
    options: {
      before: { type: "string", multiple: true, default: [] },
      after: { type: "string", multiple: true, default: [] },
    },
  });
  if (values.before.length + values.after.length === 0) {
    throw new Error(USAGE);
  }
  const repository = readRepository();
  const folder = git(["branch", "--show-current"]);
  if (!folder) {
    throw new Error("Check out the branch of the pull request first.");
  }

  const before = storeImages(values.before, folder);
  const after = storeImages(values.after, folder);
  const paths = [...before.values(), ...after.values()];
  const message = `docs: add screenshots of ${folder}`;
  let commit: string;
  try {
    commit = publish(paths, message);
  } catch {
    console.error("Trying once more, because someone else may have pushed first.");
    commit = publish(paths, message);
  }
  console.info(toMarkdown(before, after, `https://github.com/${repository}/blob/${commit}`));
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
