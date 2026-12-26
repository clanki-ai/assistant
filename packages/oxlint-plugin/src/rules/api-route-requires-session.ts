import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const sessionChecks = new Set([
  "requireSession",
  "requireUserId",
  "runAuthenticatedApiHandler",
  "runDesktopApiHandler",
]);

function isNode(value: unknown): value is ESTree.Node {
  return typeof value === "object" && value !== null && "type" in value;
}

function checksSession(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some((child) => checksSession(child));
  }
  if (!isNode(value)) {
    return false;
  }
  if (
    value.type === "CallExpression" &&
    value.callee.type === "Identifier" &&
    sessionChecks.has(value.callee.name)
  ) {
    return true;
  }
  return Object.entries(value).some(([key, child]) => key !== "parent" && checksSession(child));
}

/** The lint config scopes this to the API routes. */
export const apiRouteRequiresSession = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Require every API handler to check the session itself." },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (node.callee.type !== "Identifier" || node.callee.name !== "defineRoute") {
          return;
        }
        const handlers = node.arguments.at(1);
        if (handlers?.type !== "ObjectExpression") {
          return;
        }
        for (const handler of handlers.properties) {
          if (handler.type === "Property" && !checksSession(handler.value)) {
            context.report({
              node: handler.key,
              message:
                "Check the session in this handler with `runAuthenticatedApiHandler` or `requireUserId`. Exceptions belong in `lib/auth-policy.ts`.",
            });
          }
        }
      },
    };
  },
});
