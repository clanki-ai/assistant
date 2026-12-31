/** What the user sees while a tool of Clanki itself runs, because its name is only for the AI. */
const OWN_TOOL_LABELS = {
  list_entities: "Looking at your tables",
  create_entity: "Creating a table",
  modify_entity: "Changing a table",
  change_column_type: "Changing a table",
  list_links: "Looking at how your tables are connected",
  create_link: "Connecting two tables",
  query_rows: "Looking something up",
  list_automations: "Looking at your automations",
  get_automation: "Checking an automation",
  list_automation_runs: "Checking what your automations did",
  create_automation: "Creating an automation",
  update_automation: "Changing an automation",
  delete_automation: "Deleting an automation",
  get_connected_tool: "Checking what a service can do",
  list_servers: "Looking at your connections",
  offer_server: "Offering to connect a service",
  list_apps: "Looking at your apps",
  save_app: "Working on an app",
  set_app_icon: "Changing the icon of an app",
  delete_app: "Deleting an app",
  save_note: "Saving a note",
  remove_note: "Removing a note",
  start_background_task: "Starting a background task",
  list_background_tasks: "Looking at the background tasks",
  read_background_task: "Checking a background task",
  message_background_task: "Giving a background task a message",
  stop_background_task: "Stopping a background task",
  stay_silent: "Deciding whether to tell you",
  read_page: "Reading a web page",
  open_page: "Opening a web page",
  look_at_page: "Looking at a web page",
  click: "Clicking on a website",
  fill: "Filling in a form",
  press_key: "Using a website",
  web_search: "Searching the web",
} satisfies Record<string, string>;

export type OwnToolName = keyof typeof OWN_TOOL_LABELS;

const labels: ReadonlyMap<string, string> = new Map(Object.entries(OWN_TOOL_LABELS));

/** A chat can hold a tool that is gone, or one that this version of the phone app does not know. */
const UNKNOWN_TOOL = "Working on your question";

export const getOwnToolLabel = (name: string): string => labels.get(name) ?? UNKNOWN_TOOL;
