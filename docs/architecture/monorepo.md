# Monorepo plan

How Clanki moves from one package to a monorepo, for [#163](https://github.com/ruudandriessen/ontology/issues/163). Update this file in the pull request that finishes a step.

Clanki is greenfield: breaking changes are fine, and no old data or behavior has to be kept.

## Where we are

Done: pnpm, Node 24, portless, Vite+, `t3.json`, the whole app moved to `apps/web`, imports that follow the planned packages, and pages that use only the API. It still runs on TanStack Start, which serves both.

Being built in other threads:

- `packages/providers`: agent sessions for Grok and Claude.
- `apps/desktop`: an Electron app that starts the built server as a child process.

The core types of `ontology` (Person, Message, Parcel and so on) are [designed](../design/core-types.md) but not built.

## Target layout

```
apps/
  web/            React app without server code: routes, components, client data layer
  server/         HTTP API, auth, chat, startup, and the `npx clanki` entry
  desktop/        Electron shell around the server
packages/
  home/           where Clanki stores things: `~/.clanki` or `CLANKI_HOME`
  contracts/      Zod schemas and types shared by client and server
  db/             Drizzle schema, migrations, opening and locking the database
  ontology/       the data model: entities, links, rows, validation, core types
  engine/         workflows: triggers, automations, steps, runs, and the job runner
  integrations/   external services that ship with Clanki, starting with Gmail
  providers/      AI vendors: sign-in, models and agent sessions
```

The product is called Clanki. The word "ontology", its old name, is only for the data model: this package, and the `ontology_` tables, whose prefix also keeps their names apart from those of entities.

Packages are named `@clanki/*`. They export TypeScript source and have no build step of their own.

### Who may import whom

| Package        | May import                                           |
| -------------- | ---------------------------------------------------- |
| `home`         | nothing of ours                                      |
| `contracts`    | nothing of ours                                      |
| `db`           | `contracts`                                          |
| `ontology`     | `db`, `contracts`                                    |
| `engine`       | `ontology`, `db`, `contracts`, types of `providers`  |
| `integrations` | `engine`, `ontology`, `db`, `contracts`              |
| `providers`    | `home`, `contracts`                                  |
| `apps/server`  | all packages                                         |
| `apps/web`     | `contracts`; it reaches the server only through HTTP |
| `apps/desktop` | `home`; it starts the server as a process            |

- Rows publish change events and the engine subscribes. `ontology` never knows about automations.
- The engine gets its AI provider as an argument. Integrations register job handlers and triggers with the engine, which never imports them.
- `apps/server` connects everything at startup. Only it reads the configuration and reports to Sentry. Packages get settings and an error callback as arguments.

### Where today's code goes

Paths are inside `apps/web/src`.

| Code                                                                                                                                                                                                                                 | Goes to        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| `components/`, pages in `routes/`, `lib/db`, `lib/entities`, theme, all `api.ts` clients, `automations/display.ts`, `session-client.ts`, `lib/chats/activity.ts`, `lib/ai/tool-approval`                                             | stays in `web` |
| `lib/zod/json.ts`, `lib/errors.ts`, `lib/api/schemas.ts`, `lib/chats/images.ts` and `turn-events.ts`, `provider.ts` and `types.ts` in `integrations/mail`, and the `types.ts` files of ontology, automations, integrations and chats | `contracts`    |
| `db/`, `jobs/schema.ts`, `../drizzle`                                                                                                                                                                                                | `db`           |
| `lib/ontology`                                                                                                                                                                                                                       | `ontology`     |
| `lib/automations`, the runner and queue in `jobs/`                                                                                                                                                                                   | `engine`       |
| `lib/integrations`, without `client.ts`, `api.ts` and what `contracts` gets                                                                                                                                                          | `integrations` |
| `routes/api`, `lib/auth*.ts`, `lib/api/response.ts`, the rest of `lib/ai` and `lib/chats`, `config/`, `lib/mail.ts`, `lib/runtime.ts`, `../bin`                                                                                      | `server`       |

## How today's code keeps to these rules

The lint rule in `scripts/package-boundaries.ts` knows which package each file will move to, and reports imports, including types and `import()`, that the table above does not allow. It checks the packages in `packages/` too. `@clanki/providers/status`, the shape of a provider's status, counts as `contracts` because the browser reads it. When a step moves files, remove their lines from the rule.

`client.tsx`, `start.ts`, `lib/auth-middleware.ts` and `lib/script-nonce.ts` exist only for TanStack Start. The rule calls them `start`, and `router.tsx` as well while it uses the nonce. Step 7 removes them.

Pages use only `/api`, and Start sends an empty page for each of them (`defaultSsr: false`). The browser decides when to show the page that asks for a link. That protects nothing: the server checks the session of every API request.

- **Mail** is kept up to date by `createMailSync()`, which takes the mail provider, the credential store and the error callback. The server makes one in `lib/mail.ts`, and hands it the jobs that say that something changed. What differs per mail service is in `integrations/mail/provider.ts`, and all use of the IMAP library in `connection.ts` next to it.
- **The engine** gets a function that asks the AI provider as an argument of `executeAutomationRun()`, and the error callback in `subscribeAutomationsToRowEvents()` and `createJobRunner()`.
- **Core type names** are in `ontology/types.ts`. An integration contract can only use those names.
- **`lib/runtime.ts`** connects these at startup.

No integration has its own trigger yet: Gmail writes rows, and automations react to those.

### Row events

`subscribeToRowEvents()` in `ontology/events.ts` takes a function that gets each event just before its row is written, and returns statements for the same batch. So a row, its external id, its automation runs and their jobs are saved together or not at all. To give events the complete row, `ontology/rows.ts` works out the row, including its id, before writing it. Row writes therefore run one at a time.

Automations do not react to rows that an automation wrote.

## Remaining steps

One pull request or more per step, and the app works after each. Every step must pass `pnpm check` and the [smoke test](#smoke-test).

1. ~~**Make imports follow the rules, in place.**~~ Done.
2. ~~**Replace the server functions** with API endpoints and a session endpoint.~~ Done.
3. **Extract `contracts`.** Also verify: no server code ends up in the browser build.
4. **Extract `db`**, with its migrations and the test database helper. Also verify: an empty folder and an existing database both migrate, in development and in the built server.
5. **Extract `ontology`, then `engine`, then `integrations`,** each with its tests. Also verify: a job interrupted by a restart runs again.
6. **Use `packages/providers`.** Done: it replaced TanStack AI, and chats moved from the browser's storage to the database. Left: the browser imports the schema in `@clanki/providers/status`, which belongs in `contracts`.
7. **Create `apps/server` and drop TanStack Start.** First put all API handlers behind one `createApp()` that Start calls, as a separate pull request. Then let the new server call it and serve the web build. Also verify: every request check in `server.test.ts` passes against the new server, chat streams without delay, and `apps/desktop` starts the new entry.
8. **Settle on `~/.clanki`**, as described below. Done for the web server and desktop.
9. **Package for `npx clanki`.** Bundle the server with `vp pack`. Keep libSQL and the Grok SDK outside the bundle, because they find their binaries on disk, and leave source maps out. Also verify in CI: the packed file installs in an empty folder and starts.

   Decide two things before the first desktop installer:
   - **Where its profile goes.** `productName: "Clanki"` puts it in `~/Library/Application Support/Clanki`, which an unrelated app already uses on the owner's machine. The installed app needs a path of its own.
   - **How it starts the server.** The child process needs Electron's `RunAsNode` fuse, which hardened builds turn off. Either keep the fuse on, or start the server with `utilityProcess`.

Later and separately: offline caching and mobile.

## Decisions

- **No server rendering.** TanStack Start goes, TanStack Router stays. The HTML becomes a public, empty page; the API protects the data.
- **AI runs on the user's own subscription,** signed in on the machine that runs the server. We use the `claude` installed there and do not ship it: it is 337 MB.
- **Provider sessions are our own small interface:** start, send, stream events, approve or deny a tool, stop. There is one adapter per vendor, on the SDK's own approval callbacks.
- **Clanki's home is `~/.clanki`,** or `CLANKI_HOME`:
  - `providers/<vendor>/`: AI sign-ins, shared by all checkouts and installed apps
  - `data/`: the database, `clanki.db`, and local secret of the web server, desktop and `npx clanki`. A database with its old name, `ontology.db`, is renamed at the start. `credential-key` encrypts the credentials in that database
  - `logs/`
- **Every checkout uses `~/.clanki`** too. Git worktrees, where agents work, get their own `CLANKI_HOME` in `.env` from `scripts/setup-worktree.ts`; the app does not know about worktrees.
- **Credentials of other services are encrypted in the database,** by the store in `db/credentials.ts`. Its key is a file next to the database, also for the desktop app: in the keychain of the system, `pnpm start` and `npx clanki` could not read it.
- **One server per data folder.** A lock enforces it, so `npx clanki` and desktop cannot run at the same time on the same data.

Still to check: whether Anthropic's terms allow personal subscriptions in other apps.

## Things to know

### Packages

- Never delete `pnpm-lock.yaml` to solve a conflict: a fresh resolve breaks the build, because newer TanStack DB packages do not match each other. Take the version from `main` and run `pnpm install`.
- `npm` and `npx` refuse to run inside the repository on another Node version. Use `pnpm dlx`.
- pnpm settings live in `pnpm-workspace.yaml`. A package with an install script needs a line under `allowBuilds`.
- `pnpm install` reports unmet peers for `@tanstack/ai-react`, which cause no known problem.

### Vite+

- Lint, format and test projects are set up in the root `vite.config.ts`. A package with tests needs its own `vite.config.ts`.
- Import test functions from `vite-plus/test`. `vp check` also checks types, so there is no `tsc`.
- Vite allows one development server per checkout. `server.test.ts` passes `--bypass-lock` so that it runs next to yours.
- `@tanstack/devtools-vite` must stay the first Vite plugin.
- `server.fs.deny` replaces Vite's own list. A test compares the two, so an upgrade that adds a default fails there. Vite serves files of the whole repository, not only of `apps/web`.
- Vite+ can cache tasks, but it does not see environment variables unless they are listed. `SENTRY_AUTH_TOKEN` must be, or uploads silently stop.
- After changing how the client is built, check that the devtools are still absent from the production build.

### Running

- `.env` is found in the folder you run from, so run from the root. Only `CLANKI_HOME` is also taken from the root `.env` elsewhere, by `loadCheckoutHome()`.
- portless passes its address in `PORTLESS_URL`, and the request check trusts exactly that. Behind it the server sees `http:`, so redirects must be paths, not full addresses.
- In a worktree, the address starts with the last part of the branch name. Get it with `pnpm --silent portless get clanki`.
- Without a terminal, portless cannot ask for the password that port 443 needs. Start its proxy on another port first: `pnpm portless proxy start -p 1355 --skip-trust`.
- Sign-in cookies have the `__Secure-` prefix behind portless, and not on plain localhost.
- In development, a page takes a moment to become interactive, and the network is never idle because of the devtools. Wait for an element or sign in through the API instead.

### Desktop

- The window shows untrusted mail, so it has no preload script and no IPC.
- Start the server with Electron's own binary and `ELECTRON_RUN_AS_NODE=1`. libSQL and both AI SDKs loaded that way in Electron 45 without a rebuild.
- Keep the port the same between starts: browser storage belongs to an address.
- An app opened from the macOS Finder does not get the shell's `PATH`, so it may not find `claude`.

## Smoke test

`pnpm smoke` must pass before every pull request; CI runs it too. It uses the app in headless Chrome as a new user would, against `pnpm dev` and against `pnpm build && pnpm start`. The steps are in [`scripts/smoke.ts`](../../scripts/smoke.ts). Change them there when a step of this plan changes what they rely on.

It does not go through portless, so check a change to that by hand, as described under [Running](#running).
