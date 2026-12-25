# Monorepo plan

How Clanki moves from one package to a monorepo, for [#163](https://github.com/ruudandriessen/ontology/issues/163). Update this file in the pull request that finishes a step.

Clanki is greenfield: breaking changes are fine, and no old data or behavior has to be kept.

## Where we are

Done: pnpm, Node 24, portless, Vite+, `t3.json`, and the whole app moved to `apps/web`. It still runs on TanStack Start, which serves both the pages and the API.

Being built in other threads:

- `packages/providers`: agent sessions for Grok and Claude.
- `apps/desktop`: an Electron app that starts the built server as a child process.

The core types of `ontology` (Person, Message, Parcel and so on) are designed in a document on the local branch `design/core-types`, which is not pushed yet.

## Target layout

```
apps/
  web/            React app without server code: routes, components, client data layer
  server/         HTTP API, auth, chat, startup, and the `npx clanki` entry
  desktop/        Electron shell around the server
packages/
  contracts/      Zod schemas and types shared by client and server
  db/             Drizzle schema, migrations, opening and locking the database
  ontology/       the data model: entities, links, rows, validation, core types
  engine/         workflows: triggers, automations, steps, runs, and the job runner
  integrations/   external services that ship with Clanki, starting with Gmail
  providers/      AI vendors: sign-in, models and agent sessions
```

Packages are named `@clanki/*`. They export TypeScript source and have no build step of their own.

### Who may import whom

| Package        | May import                                           |
| -------------- | ---------------------------------------------------- |
| `contracts`    | nothing of ours                                      |
| `db`           | `contracts`                                          |
| `ontology`     | `db`, `contracts`                                    |
| `engine`       | `ontology`, `db`, `contracts`, types of `providers`  |
| `integrations` | `engine`, `ontology`, `db`, `contracts`              |
| `providers`    | `contracts`                                          |
| `apps/server`  | all packages                                         |
| `apps/web`     | `contracts`; it reaches the server only through HTTP |
| `apps/desktop` | no package; it starts the server as a process        |

- Rows publish change events and the engine subscribes. `ontology` never knows about automations.
- The engine gets its AI provider as an argument. Integrations register job handlers and triggers with the engine, which never imports them.
- `apps/server` connects everything at startup. Only it reads the configuration and reports to Sentry. Packages get settings and an error callback as arguments.

### Where today's code goes

Paths are inside `apps/web/src`.

| Code                                                                                                                                                                | Goes to        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `components/`, pages in `routes/`, `lib/db`, `lib/entities`, theme and UI hints, all `api.ts` clients, `auth-client.ts`, `lib/ai/chat-*.ts`, `lib/ai/tool-approval` | stays in `web` |
| `lib/zod/json.ts`, `lib/errors.ts`, `lib/api/schemas.ts`, `lib/ai/tools/definitions.ts`, and the `types.ts` files that both sides use                               | `contracts`    |
| `db/`, `jobs/schema.ts`, `../drizzle`                                                                                                                               | `db`           |
| `lib/ontology`, the write context and row events of `lib/automations`                                                                                               | `ontology`     |
| the rest of `lib/automations`, the runner and queue in `jobs/`                                                                                                      | `engine`       |
| `lib/integrations`, without `session.ts`, `client.ts`, `api.ts` and `explore.functions.ts`                                                                          | `integrations` |
| `routes/api`, `lib/auth*.ts`, `lib/api/response.ts`, `lib/ai/tools/server.ts`, `lib/ai/tool-call-log.ts`, `config/`, `lib/runtime.ts`, `../bin`                     | `server`       |

## Imports that break these rules today

The first four are cycles between files. Oxlint does not report them, because part of each goes through a type import or `await import()`.

| Import                                                                               | Fix                                                                                                                                          |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `ontology/rows` → `automations/events` and `automations/write-context`               | Move the write context and the event types to `ontology`. Rows publish; the engine subscribes at startup and starts the matching automations |
| `automations/context` → `ontology/rows`, through `await import()`                    | Import it normally once the line above is done                                                                                               |
| `integrations/gmail/watch` → `integrations/integrations`, through `await import()`   | Move the query for watches that need renewal to its own file                                                                                 |
| `ontology/entities` and `ontology/types` → `integrations/reserved-names`             | The reserved names become the names of the core types, which `ontology` defines itself. Until those exist, pass the names in at startup      |
| `automations/validation` → `integrations/reserved-names`                             | Ask `ontology`                                                                                                                               |
| `automations/serialize` → `integrations/serialize`                                   | Move the JSON helpers to `contracts`                                                                                                         |
| `automations/executor` and `automations/run` → `ai/index`                            | Pass the provider in. `run` also checks for `AiPermanentError`, a class of the providers: move that error to `contracts`                     |
| `automations/write-context` → `auth-session`                                         | Keep the session lookup in the server; `ontology` takes a user ID                                                                            |
| `integrations/session` and `integrations/explore.functions` → `auth-session`, `auth` | Move both to the server                                                                                                                      |
| `automations/events`, `integrations/sync` and `gmail/watch` → `sentry/capture`       | Pass an error callback in                                                                                                                    |
| `gmail/credentials`, `gmail/watch` and `gmail/push` → `config`                       | Pass the Google and push settings in                                                                                                         |
| `db/client.test.ts` → `ontology`                                                     | Move those cases to `ontology`                                                                                                               |

No integration has its own trigger yet: Gmail writes rows, and automations react to those.

**Known gap:** a row is saved first, and its automation run and job right after it. A crash in between loses the trigger. Let subscribers add their statements to the batch that writes the row. Keep this in mind when designing the publish function, even if it is fixed in its own pull request.

## Remaining steps

One pull request or more per step, and the app works after each. Every step must pass `pnpm check`, `pnpm build` and the [smoke test](#smoke-test).

1. **Fix the imports above, in place.** No file changes package yet. Also verify: a row still starts its automation, whether it is written by the API, chat, another automation or a Gmail sync.
2. **Replace the server functions** in `auth.functions.ts` and `explore.functions.ts` with API endpoints and the auth client. Pass the user ID to the chat tools instead of calling `getRequest()`. Also verify: new endpoints refuse requests without a session, except those listed in `auth-policy.ts`.
3. **Extract `contracts`.** Also verify: no server code ends up in the browser build.
4. **Extract `db`**, with its migrations and the test database helper. Also verify: an empty folder and an existing database both migrate, in development and in the built server.
5. **Extract `ontology`, then `engine`, then `integrations`,** each with its tests. Also verify: a job interrupted by a restart runs again, and a Gmail push is still refused without a token.
6. **Use `packages/providers`** when it lands. It replaces TanStack AI on the server and `lib/ai/providers`. Chats move from the browser's storage to the database in this step. Also verify: a tool that needs approval never runs before it is approved.
7. **Create `apps/server` and drop TanStack Start.** First put all API handlers behind one `createApp()` that Start calls, as a separate pull request. Then let the new server call it and serve the web build. Also verify: every request check in `server.test.ts` passes against the new server, chat streams without delay, and `apps/desktop` starts the new entry.
8. **Settle on `~/.clanki`** for installed apps, as described below.
9. **Package for `npx clanki`.** Bundle the server with `vp pack`. Keep libSQL and the Grok SDK outside the bundle, because they find their binaries on disk, and leave source maps out. Also verify in CI: the packed file installs in an empty folder and starts.

Later and separately: offline caching and mobile.

## Decisions

- **No server rendering.** TanStack Start goes, TanStack Router stays. The HTML becomes a public, empty page; the API protects the data.
- **AI runs on the user's own subscription,** signed in on the machine that runs the server. We use the `claude` installed there and do not ship it: it is 337 MB.
- **Provider sessions are our own small interface:** start, send, stream events, approve or deny a tool, stop. There is one adapter per vendor, on the SDK's own approval callbacks.
- **Clanki's home is `~/.clanki`,** or `CLANKI_HOME`:
  - `providers/<vendor>/`: AI sign-ins, shared by all checkouts and installed apps
  - `data/`: the database and auth secret of an installed app (`npx clanki` and desktop)
  - `logs/`
- **Development checkouts keep `.data`** in the checkout. The `npx` entry and the desktop app point `DATA_DIR` at `~/.clanki/data`; the default in the configuration does not change.
- **One server per data folder.** A lock enforces it, so `npx clanki` and desktop cannot run at the same time on the same data.

Still to check: whether Anthropic's terms allow personal subscriptions in other apps.

## Things to know

### Packages

- Never delete `pnpm-lock.yaml` to solve a conflict: a fresh resolve breaks the build, because newer TanStack DB packages do not match each other. Take the version from `main` and run `pnpm install`.
- `npm` and `npx` refuse to run inside the repository on another Node version. Use `pnpm dlx`.
- pnpm settings live in `pnpm-workspace.yaml`. A package with an install script needs a line under `allowBuilds`.
- `pnpm install` reports unmet peers for `@tanstack/ai-react` and `better-auth`. Neither causes a known problem.

### Vite+

- Lint, format and test projects are set up in the root `vite.config.ts`. A package with tests needs its own `vite.config.ts`.
- Import test functions from `vite-plus/test`. `vp check` also checks types, so there is no `tsc`.
- Vite allows one development server per checkout. `server.test.ts` passes `--bypass-lock` so that it runs next to yours.
- `server.fs.deny` replaces Vite's own list. A test compares the two, so an upgrade that adds a default fails there. Vite serves files of the whole repository, not only of `apps/web`.
- Vite+ can cache tasks, but it does not see environment variables unless they are listed. `SENTRY_AUTH_TOKEN` must be, or uploads silently stop.
- After changing how the client is built, check that the devtools are still absent from the production build.

### Running

- `.env` and `.data` are found in the folder you run from, so run from the root. `node apps/web/bin/start.mjs` works from any folder, but pass an absolute `DATA_DIR` then.
- portless passes its address in `PORTLESS_URL`, and the request check trusts exactly that. Behind it the server sees `http:`, so redirects must be paths, not full addresses.
- In a worktree, the address starts with the last part of the branch name. Get it with `pnpm --silent portless get clanki`.
- Sign-in cookies have the `__Secure-` prefix behind portless, and not on plain localhost.
- In development, a page takes a moment to become interactive, and the network is never idle because of the devtools. Wait for an element or sign in through the API instead.

### Desktop

- Start the server with Electron's own binary and `ELECTRON_RUN_AS_NODE=1`. libSQL and both AI SDKs loaded that way in Electron 45 without a rebuild.
- Keep the port the same between starts: browser storage belongs to an address, and chats are still stored there.
- An app opened from the macOS Finder does not get the shell's `PATH`, so it may not find `claude`.

## Smoke test

Run this in a headless browser before every pull request that touches the server, the build or the package layout. Do it once against `pnpm dev` and once against `pnpm build && pnpm start`, each with an empty `DATA_DIR`. [AGENTS.md](../../AGENTS.md#run-and-verify-your-change) shows how to start the app and drive a browser.

1. Open `/entities` signed out. It redirects to `/login?redirect=%2Fentities`.
2. Create the account in the form. You land on `/entities`.
3. Sign out. `GET /api/entities` returns 401. Sign in again through the form.
4. Create an entity: `POST /api/entities` with `{"name":"order","columns":[{"name":"title","type":"text"}]}`.
5. Start a small HTTP server that records requests, and point an automation at it: `POST /api/automations` with `{"name":"On order","enabled":true,"definition":{"version":1,"trigger":{"type":"row.created","entity":"order"},"steps":[{"key":"notify","type":"webhook","method":"POST","url":"http://127.0.0.1:<port>/"}]}}`.
6. Add a row: `POST /api/entities/order/rows` with `{"rows":[{"title":"hello"}]}`. The webhook arrives within seconds, and `/entities/order` shows the row.
7. The console shows no errors except the 401s of step 3.
8. A request with an unknown `Host` gets 421, and a `POST` with a foreign `Origin` gets 403. In development, `/@fs/<checkout>/.env.example` gets 403.

Turning this into a script in the repository would be a good first task.
