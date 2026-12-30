type ToolLabel = {
  /** Also for a call that waits, failed or was declined. */
  doing: string;
  done: string;
};

/** What the user sees of each tool of Clanki itself, because its name is only for the AI. */
const OWN_TOOL_LABELS = {
  list_entities: { doing: "Looking at your tables", done: "Looked at your tables" },
  create_entity: { doing: "Creating a table", done: "Created a table" },
  modify_entity: { doing: "Changing a table", done: "Changed a table" },
  list_links: {
    doing: "Looking at how your tables are connected",
    done: "Looked at how your tables are connected",
  },
  create_link: { doing: "Connecting two tables", done: "Connected two tables" },
  query_rows: { doing: "Looking something up", done: "Looked something up" },
  list_automations: { doing: "Looking at your automations", done: "Looked at your automations" },
  get_automation: { doing: "Checking an automation", done: "Checked an automation" },
  list_automation_runs: {
    doing: "Checking what your automations did",
    done: "Checked what your automations did",
  },
  create_automation: { doing: "Creating an automation", done: "Created an automation" },
  update_automation: { doing: "Changing an automation", done: "Changed an automation" },
  delete_automation: { doing: "Deleting an automation", done: "Deleted an automation" },
  get_connected_tool: {
    doing: "Checking what a service can do",
    done: "Checked what a service can do",
  },
  list_servers: { doing: "Looking at your connections", done: "Looked at your connections" },
  offer_server: { doing: "Offering to connect a service", done: "Offered to connect a service" },
  list_apps: { doing: "Looking at your apps", done: "Looked at your apps" },
  save_app: { doing: "Working on an app", done: "Saved an app" },
  set_app_icon: { doing: "Changing the icon of an app", done: "Changed the icon of an app" },
  delete_app: { doing: "Deleting an app", done: "Deleted an app" },
  save_note: { doing: "Saving a note", done: "Saved a note" },
  remove_note: { doing: "Removing a note", done: "Removed a note" },
  start_background_task: {
    doing: "Starting a background task",
    done: "Started a background task",
  },
  list_background_tasks: {
    doing: "Looking at the background tasks",
    done: "Looked at the background tasks",
  },
  read_background_task: {
    doing: "Checking a background task",
    done: "Checked a background task",
  },
  message_background_task: {
    doing: "Giving a background task a message",
    done: "Gave a background task a message",
  },
  stop_background_task: {
    doing: "Stopping a background task",
    done: "Stopped a background task",
  },
  stay_silent: { doing: "Deciding whether to tell you", done: "Had nothing to tell you" },
  read_page: { doing: "Reading a web page", done: "Read a web page" },
  web_search: { doing: "Searching the web", done: "Searched the web" },
} satisfies Record<string, ToolLabel>;

export type OwnToolName = keyof typeof OWN_TOOL_LABELS;

const labels: ReadonlyMap<string, ToolLabel> = new Map(Object.entries(OWN_TOOL_LABELS));

/** A chat can hold a tool that is gone, or one that this version of the phone app does not know. */
const UNKNOWN_TOOL: ToolLabel = {
  doing: "Working on your question",
  done: "Worked on your question",
};

export const getOwnToolLabel = (name: string): ToolLabel => labels.get(name) ?? UNKNOWN_TOOL;
