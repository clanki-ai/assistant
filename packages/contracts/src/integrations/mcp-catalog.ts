/** What a service is for. The list of services shows each group under its own title. */
export type ServiceGroup = "schedule" | "tasks" | "notes" | "home";

export type McpCatalogEntry = {
  /** Saved with the connection, so it never changes. */
  id: string;
  name: string;
  /** One short line, because the list cuts off the rest. */
  description: string;
  group: ServiceGroup;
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
    group: "notes",
    url: "https://mcp.airtable.com/mcp",
  },
  {
    id: "atlassian",
    name: "Atlassian",
    description: "Works with Jira and Confluence",
    group: "tasks",
    url: "https://mcp.atlassian.com/v2/mcp",
    freeReads: { except: [] },
  },
  {
    id: "cal",
    name: "Cal.com",
    description: "Manages your bookings",
    group: "schedule",
    url: "https://mcp.cal.com/mcp",
  },
  {
    id: "clickup",
    name: "ClickUp",
    description: "Finds and edits your tasks",
    group: "tasks",
    url: "https://mcp.clickup.com/mcp",
  },
  {
    id: "evernote",
    name: "Evernote",
    description: "Finds and adds notes",
    group: "notes",
    url: "https://mcp.evernote.com/mcp",
  },
  {
    id: "fireflies",
    name: "Fireflies",
    description: "Searches your meetings",
    group: "schedule",
    url: "https://api.fireflies.ai/mcp",
  },
  {
    id: "github",
    name: "GitHub",
    description: "Works with your issues and code",
    group: "tasks",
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
    group: "schedule",
    url: "https://mcp.granola.ai/mcp",
    freeReads: { except: [] },
  },
  {
    id: "homey",
    name: "Homey",
    description: "Controls your smart home",
    group: "home",
    url: "https://mcp.athom.com",
  },
  {
    id: "linear",
    name: "Linear",
    description: "Finds and edits your issues",
    group: "tasks",
    url: "https://mcp.linear.app/mcp",
    freeReads: { except: ["extract_images"] },
  },
  {
    id: "miro",
    name: "Miro",
    description: "Reads and adds to your boards",
    group: "notes",
    url: "https://mcp.miro.com",
    freeReads: { except: [] },
  },
  {
    id: "monday",
    name: "monday.com",
    description: "Works with your boards",
    group: "tasks",
    url: "https://mcp.monday.com/mcp",
    freeReads: { except: [] },
  },
  {
    id: "notion",
    name: "Notion",
    description: "Finds and edits your pages",
    group: "notes",
    url: "https://mcp.notion.com/mcp",
    freeReads: { except: [] },
  },
  {
    id: "readwise",
    name: "Readwise",
    description: "Finds your highlights and articles",
    group: "notes",
    url: "https://mcp2.readwise.io/mcp",
    freeReads: { except: [] },
  },
  {
    id: "ticktick",
    name: "TickTick",
    description: "Reads and manages your tasks",
    group: "tasks",
    url: "https://mcp.ticktick.com",
  },
  {
    id: "todoist",
    name: "Todoist",
    description: "Reads and manages your tasks",
    group: "tasks",
    url: "https://ai.todoist.net/mcp",
    freeReads: { except: [] },
  },
];
