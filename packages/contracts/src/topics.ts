import * as Schema from "effect/Schema";

/** What can change on the server while an app is open. Whoever writes announces it, once it is saved. */
export const topics = {
  /** Also their columns, and the links between them. */
  entities: "entities",
  /** Which rows an entity has, and what is in them. */
  rows: (entity: string) => `rows:${entity}` as const,
  /** Which chat is the thread, and whether it is busy. */
  thread: "thread",
  /** Not each piece of an answer that is being written: the events of the chat have those. */
  chat: (chatId: string) => `chat:${chatId}` as const,
  /** Which background tasks a chat has, and the state of each. */
  tasks: (chatId: string) => `tasks:${chatId}` as const,
  /** Which tasks start later. */
  scheduledTasks: "scheduled-tasks",
  /** Which automations there are, what is in them, and when each runs next. */
  automations: "automations",
  /** Which runs an automation has, and the state of each. Not its steps, which no screen shows. */
  automationRuns: (automationId: number | string) => `automation-runs:${automationId}` as const,
  /** Which apps there are, and what they are called. */
  apps: "apps",
  /** The page of one app. */
  app: (slug: string) => `app:${slug}` as const,
  /** Which spaces there are, and what and who is in them. */
  spaces: "spaces",
  /** Also how their last sync went. Not how far one is that runs. */
  integrations: "integrations",
  /** Also their tools, and what the user chose for those. */
  mcpServers: "mcp-servers",
  notes: "notes",
  aiSettings: "ai-settings",
  timeZone: "time-zone",
  errorReports: "error-reports",
  /** Which devices have access. */
  devices: "devices",
  /** Whether Connect is on, and what this server knows of the relay. */
  connect: "connect",
} as const;

type Topics = (typeof topics)[keyof typeof topics];
export type Topic = Extract<Topics, string> | ReturnType<Exclude<Topics, string>>;

/** `following` comes first. What changed before that is not told. */
export const changeEventSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("following") }),
  // Of any name, because the server can be newer than the app.
  Schema.Struct({
    type: Schema.Literal("changed"),
    topics: Schema.Array(Schema.String),
    /** The number of the last of these changes. An answer with it or a higher one has them all. */
    change: Schema.optionalKey(Schema.Int),
  }),
]);

export type ChangeEvent = typeof changeEventSchema.Type;
