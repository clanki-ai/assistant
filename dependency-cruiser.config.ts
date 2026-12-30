import type { IConfiguration, ICruiseOptions, IForbiddenRuleType } from "dependency-cruiser";

const mayImport: Record<string, string[]> = {
  "packages/home": [],
  "packages/bundle": [],
  "packages/server-process": ["packages/contracts"],
  "packages/contracts": [],
  "packages/licenses": ["packages/contracts"],
  "packages/client": ["packages/connect", "packages/contracts"],
  "packages/connect": ["packages/contracts"],
  "packages/db": ["packages/contracts"],
  "packages/ontology": ["packages/db", "packages/contracts"],
  "packages/engine": ["packages/ontology", "packages/db", "packages/contracts"],
  "packages/integrations": [
    "packages/engine",
    "packages/ontology",
    "packages/db",
    "packages/contracts",
  ],
  "packages/mcp": ["packages/db", "packages/contracts"],
  "packages/providers": ["packages/home", "packages/contracts"],
  "packages/vm": ["packages/home", "packages/contracts"],
  "packages/oxlint-plugin": [],
  "apps/server": [
    "packages/home",
    "packages/contracts",
    "packages/connect",
    "packages/db",
    "packages/ontology",
    "packages/engine",
    "packages/integrations",
    "packages/mcp",
    "packages/providers",
    "packages/vm",
  ],
  "apps/relay": ["packages/contracts"],
  "apps/account": ["packages/contracts"],
  "apps/site": [],
  "apps/web": ["packages/client", "packages/contracts", "packages/licenses"],
  "apps/desktop": [
    "packages/bundle",
    "packages/client",
    "packages/home",
    "packages/contracts",
    "packages/server-process",
  ],
  "apps/launcher": ["packages/bundle", "packages/contracts", "packages/server-process"],
  "apps/mobile": ["packages/client", "packages/contracts", "packages/licenses"],
};

function inside(folders: string[]) {
  return folders.map((folder) => `^${folder}/`);
}

const forbidden: IForbiddenRuleType[] = [
  ...Object.entries(mayImport).map(([folder, allowed]): IForbiddenRuleType => ({
    name: `boundary-of-${folder.replace("/", "-")}`,
    severity: "error",
    from: { path: inside([folder]) },
    to: {
      path: String.raw`^(apps|packages|scripts|docs)/|^[^/]+\.[^/]+$`,
      pathNot: ["(^|/)node_modules/", ...inside([folder, ...allowed])],
    },
  })),
  {
    name: "boundaries-unknown",
    comment: "Add the new package or app to `mayImport`.",
    severity: "error",
    from: { path: "^(apps|packages)/", pathNot: inside(Object.keys(mayImport)) },
    to: {},
  },
  {
    name: "chats-through-its-index",
    comment:
      "The other files are how chats work inside. One test holds up the store, to test what happens at the same time.",
    severity: "error",
    from: {
      path: "^apps/server/",
      pathNot: [
        "^apps/server/src/lib/chats/",
        String.raw`^apps/server/src/api/routes/thread\.test\.ts$`,
      ],
    },
    to: { path: "^apps/server/src/lib/chats/", pathNot: String.raw`/index\.ts$` },
  },
  {
    name: "auth-through-its-index",
    comment: "The other files are how signing in works inside.",
    severity: "error",
    from: { path: "^apps/server/", pathNot: "^apps/server/src/lib/auth/" },
    to: { path: "^apps/server/src/lib/auth/", pathNot: String.raw`/index\.ts$` },
  },
  {
    name: "local-sign-in-not-deployed",
    comment:
      "Whoever reaches it can sign in as anyone, so only the local Worker and tests have it.",
    severity: "error",
    from: { path: "^apps/account/", pathNot: String.raw`\.test\.ts$` },
    to: { path: String.raw`^apps/account/src/local\.ts$` },
  },
  {
    name: "auth-below-the-api",
    comment: "Both need to know whose session it is, so they would depend on each other.",
    severity: "error",
    from: { path: "^apps/server/src/lib/auth/" },
    to: { path: String.raw`^apps/server/src/lib/(api/|notifications\.ts$)` },
  },
  {
    name: "client-code-without-node",
    comment: "The browser or the phone uses these, and does not have what Node provides.",
    severity: "error",
    from: { path: "^packages/(client|connect|contracts)/" },
    to: { dependencyTypes: ["core"] },
  },
  {
    name: "app-libraries-only-in-apps",
    comment: "Only the apps report errors and know the web framework.",
    severity: "error",
    from: { path: "^packages/" },
    to: {
      path: "(^|/)node_modules/@(sentry/|tanstack/react-router)|^@(sentry/|tanstack/react-router)",
    },
  },
  {
    name: "not-resolved",
    comment: "The boundaries cannot be checked for an import that leads nowhere.",
    severity: "error",
    from: {},
    // Only the runtime of Cloudflare and its tests have the first. The builds of the web app and
    // the phone app make the second, each from its own `licenses.ts`.
    to: { couldNotResolve: true, pathNot: ["^cloudflare:", "^virtual:licenses$"] },
  },
];

const options: ICruiseOptions = {
  doNotFollow: { path: "(^|/)node_modules/" },
  exclude: { path: "^apps/[^/]+/(dist|build|ios|android)/" },
  // Also imports of only types.
  tsPreCompilationDeps: true,
  // The only app with an alias that Node does not know, `@/`.
  tsConfig: { fileName: "apps/web/tsconfig.json" },
  enhancedResolveOptions: {
    exportsFields: ["exports"],
    conditionNames: ["import", "node", "default", "types"],
  },
};

const config: IConfiguration = { forbidden, options };

export default config;
