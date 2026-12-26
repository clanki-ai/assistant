import type { IConfiguration, ICruiseOptions, IForbiddenRuleType } from "dependency-cruiser";

/** What each package and app may import of ours besides itself. See `docs/architecture/monorepo.md`. */
const mayImport: Record<string, string[]> = {
  "packages/home": [],
  "packages/contracts": [],
  "packages/client": ["packages/contracts"],
  "packages/db": ["packages/contracts"],
  "packages/ontology": ["packages/db", "packages/contracts"],
  "packages/engine": ["packages/ontology", "packages/db", "packages/contracts"],
  "packages/integrations": [
    "packages/engine",
    "packages/ontology",
    "packages/db",
    "packages/contracts",
  ],
  "packages/providers": ["packages/home", "packages/contracts"],
  "packages/oxlint-plugin": [],
  "apps/server": [
    "packages/home",
    "packages/contracts",
    "packages/db",
    "packages/ontology",
    "packages/engine",
    "packages/integrations",
    "packages/providers",
  ],
  "apps/web": ["packages/client", "packages/contracts"],
  "apps/desktop": ["packages/home", "packages/contracts"],
  "apps/mobile": ["packages/client", "packages/contracts"],
};
const mayImportTypes: Record<string, string[]> = { "packages/engine": ["packages/providers"] };

function inside(folders: string[]) {
  return folders.map((folder) => `^${folder}/`);
}

const forbidden: IForbiddenRuleType[] = [
  ...Object.entries(mayImport).flatMap(([folder, allowed]): IForbiddenRuleType[] => {
    const types = mayImportTypes[folder] ?? [];
    const rule: IForbiddenRuleType = {
      name: `boundary-of-${folder.replace("/", "-")}`,
      severity: "error",
      from: { path: inside([folder]) },
      to: {
        path: String.raw`^(apps|packages|scripts|docs)/|^[^/]+\.[^/]+$`,
        pathNot: ["(^|/)node_modules/", ...inside([folder, ...allowed, ...types])],
      },
    };
    if (types.length === 0) {
      return [rule];
    }
    return [
      rule,
      {
        name: `${rule.name}-types-only`,
        severity: "error",
        from: rule.from,
        to: { path: inside(types), dependencyTypesNot: ["type-only"] },
      },
    ];
  }),
  {
    name: "boundaries-unknown",
    comment: "Add the new package or app to `mayImport` and to the monorepo plan.",
    severity: "error",
    from: { path: "^(apps|packages)/", pathNot: inside(Object.keys(mayImport)) },
    to: {},
  },
  {
    name: "client-code-without-node",
    comment: "The browser and the phone use these, and do not have what Node provides.",
    severity: "error",
    from: { path: "^packages/(client|contracts)/" },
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
    to: { couldNotResolve: true },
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
