import { defineRule, type ESTree } from "vite-plus/lint/plugins";

const effectHooks = new Set(["useEffect", "useLayoutEffect", "useInsertionEffect"]);
const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

function hookName(callee: ESTree.Expression): string | undefined {
  if (callee.type === "Identifier") {
    return callee.name;
  }
  return callee.type === "MemberExpression" && callee.property.type === "Identifier"
    ? callee.property.name
    : undefined;
}

// Agents read this message and act on it, so it walks through the alternatives first.
const message =
  "Reconsider this effect. " +
  "Can it be computed from props or state? Compute it during render; the React Compiler memoizes it. " +
  "Does it respond to a user action? Do it in that handler. " +
  "Does it reset state when a prop changes? Key the component on that prop. " +
  "Does it load data? Use a query or a live collection. " +
  "Does it read a value from outside React? Use useSyncExternalStore. " +
  "An effect is right only when it keeps something outside React in step with this component while it is mounted: " +
  "a DOM node, listener, timer, connection, request or library. " +
  "Then say what it keeps in step on the line above: " +
  "`// oxlint-disable-next-line clanki/no-unreasoned-state-sync -- <what and why>`.";

export const noUnreasonedStateSync = defineRule({
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Report every React effect hook, the usual way state gets synchronized; one that stays says why.",
    },
  },
  create(context) {
    if (testFile.test(context.filename)) {
      return {};
    }
    return {
      CallExpression(node) {
        const name = hookName(node.callee);
        if (name !== undefined && effectHooks.has(name)) {
          context.report({ node: node.callee, message });
        }
      },
    };
  },
});
