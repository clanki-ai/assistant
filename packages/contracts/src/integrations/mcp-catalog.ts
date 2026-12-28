export type McpCatalogEntry = {
  /** Saved with the connection, so it never changes. */
  id: string;
  name: string;
  /** One short line, because the list cuts off the rest. */
  description: string;
  url: string;
  /** For a service that does not let Clanki register itself. The user signs in with a code there. */
  app?: {
    /** Not a secret. A sign-in with a code needs none, so Clanki has none to keep. */
    clientId: string;
    /** Where the user chooses what the app can read. */
    accessUrl: string;
  };
};

/**
 * The MCP servers whose address Clanki knows. Each address is from the service's own documentation,
 * and each without an `app` lets Clanki register itself.
 */
export const mcpCatalog: readonly McpCatalogEntry[] = [
  {
    id: "atlassian",
    name: "Atlassian",
    description: "Works with Jira and Confluence",
    url: "https://mcp.atlassian.com/v2/mcp",
  },
  {
    id: "fireflies",
    name: "Fireflies",
    description: "Searches your meetings",
    url: "https://api.fireflies.ai/mcp",
  },
  {
    id: "github",
    name: "GitHub",
    description: "Reads your issues and code",
    url: "https://api.githubcopilot.com/mcp/readonly",
    app: {
      clientId: "Iv23liBiYEP6TXOZ85HE",
      accessUrl: "https://github.com/apps/clanki-ai/installations/new",
    },
  },
  {
    id: "granola",
    name: "Granola",
    description: "Searches your meeting notes",
    url: "https://mcp.granola.ai/mcp",
  },
  {
    id: "homey",
    name: "Homey",
    description: "Controls your smart home",
    url: "https://mcp.athom.com",
  },
  {
    id: "linear",
    name: "Linear",
    description: "Finds and edits your issues",
    url: "https://mcp.linear.app/mcp",
  },
  {
    id: "miro",
    name: "Miro",
    description: "Reads and adds to your boards",
    url: "https://mcp.miro.com",
  },
  {
    id: "notion",
    name: "Notion",
    description: "Finds and edits your pages",
    url: "https://mcp.notion.com/mcp",
  },
  {
    id: "readwise",
    name: "Readwise",
    description: "Finds your highlights and articles",
    url: "https://mcp2.readwise.io/mcp",
  },
  {
    id: "todoist",
    name: "Todoist",
    description: "Reads and manages your tasks",
    url: "https://ai.todoist.net/mcp",
  },
];
