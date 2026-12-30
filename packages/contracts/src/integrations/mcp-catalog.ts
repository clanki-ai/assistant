export type McpCatalogEntry = {
  /** Saved with the connection, so it never changes. */
  id: string;
  name: string;
  /** One short line, because the list cuts off the rest. */
  description: string;
  url: string;
  /**
   * Lets the assistant use what the service labels as read-only without asking. Only after checking in
   * its documentation or code that it labels its tools, and which of those can open any web address.
   */
  freeReads?: {
    /** These ask, because an address can carry the user's data away. */
    except: readonly string[];
  };
  /** For a service that does not let Clanki register itself. The user signs in with a code there. */
  app?: {
    /** Not a secret. A sign-in with a code needs none, so Clanki has none to keep. */
    clientId: string;
    /** Where the user chooses what the app can use. */
    accessUrl: string;
  };
};

/**
 * The MCP servers whose address Clanki knows. Each address is from the service's own documentation,
 * and each without an `app` lets Clanki register itself.
 */
export const mcpCatalog: readonly McpCatalogEntry[] = [
  {
    id: "airtable",
    name: "Airtable",
    description: "Finds and edits your records",
    url: "https://mcp.airtable.com/mcp",
  },
  {
    id: "atlassian",
    name: "Atlassian",
    description: "Works with Jira and Confluence",
    url: "https://mcp.atlassian.com/v2/mcp",
    freeReads: { except: [] },
  },
  {
    id: "cal",
    name: "Cal.com",
    description: "Manages your bookings",
    url: "https://mcp.cal.com/mcp",
  },
  {
    id: "clickup",
    name: "ClickUp",
    description: "Finds and edits your tasks",
    url: "https://mcp.clickup.com/mcp",
  },
  {
    id: "evernote",
    name: "Evernote",
    description: "Finds and adds notes",
    url: "https://mcp.evernote.com/mcp",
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
    description: "Works with your issues and code",
    url: "https://api.githubcopilot.com/mcp/",
    freeReads: { except: [] },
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
    freeReads: { except: [] },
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
    freeReads: { except: ["extract_images"] },
  },
  {
    id: "miro",
    name: "Miro",
    description: "Reads and adds to your boards",
    url: "https://mcp.miro.com",
    freeReads: { except: [] },
  },
  {
    id: "monday",
    name: "monday.com",
    description: "Works with your boards",
    url: "https://mcp.monday.com/mcp",
    freeReads: { except: [] },
  },
  {
    id: "notion",
    name: "Notion",
    description: "Finds and edits your pages",
    url: "https://mcp.notion.com/mcp",
    freeReads: { except: [] },
  },
  {
    id: "readwise",
    name: "Readwise",
    description: "Finds your highlights and articles",
    url: "https://mcp2.readwise.io/mcp",
    freeReads: { except: [] },
  },
  {
    id: "ticktick",
    name: "TickTick",
    description: "Reads and manages your tasks",
    url: "https://mcp.ticktick.com",
  },
  {
    id: "todoist",
    name: "Todoist",
    description: "Reads and manages your tasks",
    url: "https://ai.todoist.net/mcp",
    freeReads: { except: [] },
  },
];
