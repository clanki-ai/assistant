import { join, relative, sep } from "node:path";

import { definePlugin, defineRule, type ESTree } from "vite-plus/lint/plugins";

const source = join(import.meta.dirname, "../apps/web/src");
const packagesFolder = join(import.meta.dirname, "../packages");

/**
 * The package each file of `apps/web/src` will move to, by the start of its path. The first match counts.
 * See `docs/architecture/monorepo.md`. Remove a line here when its files have moved.
 */
const destinations: Array<[path: string, name: string]> = [
  // Goes away with TanStack Start, and connects pages and server until then.
  ["start.ts", "start"],
  ["lib/auth-middleware.ts", "start"],
  ["lib/auth.functions.ts", "start"],
  ["lib/document-", "start"],
  ["lib/gmail-auth.functions.ts", "start"],
  ["lib/hint-cookies.server.ts", "start"],
  ["lib/script-nonce.ts", "start"],

  ["lib/automations/api.ts", "web"],
  ["lib/automations/display.", "web"],
  ["lib/integrations/api.ts", "web"],
  ["lib/integrations/client.ts", "web"],
  ["lib/api/ai-provider.ts", "web"],
  ["lib/api/chats.ts", "web"],
  ["lib/api/client.ts", "web"],
  ["lib/chats/activity.", "web"],
  ["lib/sentry/config.ts", "web"],
  ["lib/sentry/report-issue.ts", "web"],
  ["lib/auth-client.ts", "web"],
  ["lib/auth/", "web"],

  ["lib/api/schemas.ts", "contracts"],
  ["lib/auth-config.ts", "contracts"],
  ["lib/automations/types.ts", "contracts"],
  ["lib/chats/images.", "contracts"],
  ["lib/chats/turn-events.ts", "contracts"],
  ["lib/chats/types.ts", "contracts"],
  ["lib/errors.ts", "contracts"],
  ["lib/integrations/gmail/scopes.ts", "contracts"],
  ["lib/integrations/types.ts", "contracts"],
  ["lib/ontology/types.ts", "contracts"],
  ["lib/zod/", "contracts"],

  ["db/", "db"],
  ["jobs/schema.ts", "db"],
  ["test/database.ts", "db"],
  ["lib/ontology/", "ontology"],
  ["lib/automations/", "engine"],
  ["jobs/", "engine"],
  ["lib/integrations/", "integrations"],

  ["config/", "server"],
  ["lib/ai/tool-approval/", "web"],
  ["lib/ai/", "server"],
  ["lib/api/", "server"],
  ["lib/auth", "server"],
  ["lib/error-page.", "server"],
  ["lib/chats/", "server"],
  ["lib/integration-settings.ts", "server"],
  ["lib/request-guard.ts", "server"],
  ["lib/runtime.ts", "server"],
  ["lib/script-policy.", "server"],
  ["lib/sentry/", "server"],
  ["routes/api", "server"],
  ["server.", "server"],
  ["test/api.ts", "server"],

  ["", "web"],
];

/** Parts of a package that hold only schemas, so the browser may use them as well. */
const sharedSchemas: Partial<Record<string, string>> = {
  "@clanki/providers/status": "contracts",
};

const packages = ["home", "contracts", "db", "ontology", "engine", "integrations", "providers"];

/** What each package may import besides itself. */
const allowed: Partial<Record<string, string[]>> = {
  home: [],
  contracts: [],
  db: ["contracts"],
  ontology: ["db", "contracts"],
  engine: ["ontology", "db", "contracts"],
  integrations: ["engine", "ontology", "db", "contracts"],
  providers: ["home", "contracts"],
  server: packages,
  web: ["contracts", "start"],
  start: [...packages, "server", "web"],
};
const allowedTypes: Partial<Record<string, string[]>> = { engine: ["providers"] };

/** Only the apps report errors and know the web framework. */
const appLibraries = /^@sentry\/|^@tanstack\/react-(?:start|router)/;

function destinationOf(file: string): string | undefined {
  const packagePath = relative(packagesFolder, file);
  if (!packagePath.startsWith("..")) {
    return packagePath.split(sep)[0];
  }

  const path = relative(source, file);
  return path.startsWith("..")
    ? undefined
    : destinations.find(([start]) => path.startsWith(start))?.[1];
}

/** The text of a string, or of a template without expressions. */
function literalText(node: ESTree.Expression): unknown {
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
  return node.type === "Literal" ? node.value : undefined;
}

const packageBoundaries = defineRule({
  create(context) {
    const from = destinationOf(context.filename);
    if (from === undefined) {
      return {};
    }

    function check(node: ESTree.Node, specifier: unknown, typeOnly = false) {
      if (from === undefined || typeof specifier !== "string") {
        return;
      }

      const packageName = /^@clanki\/([^/]+)/.exec(specifier)?.[1];
      const isOurs = packageName !== undefined || /^(?:[#@]\/|\.\.?\/)/.test(specifier);
      if (!isOurs) {
        if (packages.includes(from) && appLibraries.test(specifier)) {
          context.report({ node, message: `\`${from}\` may not use \`${specifier}\`.` });
        }
        return;
      }

      const target = specifier.startsWith(".")
        ? join(context.filename, "..", specifier)
        : join(source, specifier.slice(2));
      const to = sharedSchemas[specifier] ?? packageName ?? destinationOf(target);
      if (to === undefined) {
        if (packages.includes(from)) {
          context.report({
            node,
            message: `\`${from}\` may not import files outside the packages.`,
          });
        }
        return;
      }

      if (
        to !== from &&
        !allowed[from]?.includes(to) &&
        !(typeOnly && allowedTypes[from]?.includes(to))
      ) {
        context.report({
          node,
          message: `\`${from}\` may not import from \`${to}\`. See docs/architecture/monorepo.md.`,
        });
      }
    }

    return {
      ImportDeclaration: (node) => check(node, node.source.value, node.importKind === "type"),
      ExportNamedDeclaration: (node) => check(node, node.source?.value, node.exportKind === "type"),
      ExportAllDeclaration: (node) => check(node, node.source.value, node.exportKind === "type"),
      ImportExpression: (node) => check(node, literalText(node.source)),
      TSImportType: (node) => check(node, node.source.value, true),
    };
  },
});

export default definePlugin({
  meta: { name: "clanki" },
  rules: { "package-boundaries": packageBoundaries },
});
