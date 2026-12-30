import type { McpServerRecord, McpToolApproval } from "@clanki/contracts/integrations/mcp";

type Tool = McpServerRecord["tools"][number];

export type ToolGroup = {
  title: string;
  description: string;
  tools: Tool[];
  /** One choice for all of them. Null when there is only one tool. */
  change: {
    label: string;
    body: McpToolApproval;
    /** Null when the user does not have to confirm it. */
    warning: { title: string; text: string } | null;
  } | null;
};

function toGroup(server: string, title: string, tools: Tool[], isReadOnly: boolean): ToolGroup[] {
  const [first, ...others] = tools.map(({ name }) => name);
  if (first === undefined) {
    return [];
  }
  const isAllowed = tools.every(({ approval }) => approval === "allow");
  const change = {
    label: isAllowed ? "Ask for all" : "Always allow all",
    body: { names: [first, ...others], approval: isAllowed ? "ask" : "allow" },
    warning:
      isAllowed || isReadOnly
        ? null
        : {
            title: `Always allow all changes in ${server}?`,
            text: "Clanki can then change and delete things there without asking you, also in background tasks.",
          },
  } as const;
  return [
    {
      title,
      description: isAllowed
        ? "Clanki does this without asking you, also in background tasks."
        : "Clanki asks you first, unless you choose “Always allow”.",
      tools,
      change: others.length > 0 ? change : null,
    },
  ];
}

/** What the tools of a server do, as far as it says so itself. A tool without a label can do anything. */
export function groupTools({
  name,
  catalogId,
  tools,
}: Pick<McpServerRecord, "name" | "catalogId" | "tools">): ToolGroup[] {
  const readTitle = catalogId === null ? "Says it only looks things up" : "Only looks things up";
  return [
    ...toGroup(
      name,
      readTitle,
      tools.filter(({ isReadOnly }) => isReadOnly),
      true,
    ),
    ...toGroup(
      name,
      "Can make changes",
      tools.filter(({ isReadOnly }) => !isReadOnly),
      false,
    ),
  ];
}
