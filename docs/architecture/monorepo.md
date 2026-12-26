# Monorepo plan

How Clanki moves from one package to a monorepo, for [#163](https://github.com/ruudandriessen/ontology/issues/163). Update this file in the pull request that finishes a step.

Clanki is greenfield: breaking changes are fine, and no old data or behavior has to be kept.

## Where we are

Done: pnpm, Node 24, portless, Vite+, `t3.json`, the whole app moved to `apps/web`, imports that follow the planned packages, pages that use only the API, `packages/contracts`, `packages/client`, `packages/db`, `packages/ontology`, `packages/engine`, `packages/integrations` and `apps/server`, which serves the API and the build of `apps/web`.

Being built in other threads:

- `packages/providers`: agent sessions for Grok and Claude.
- `apps/desktop`: an Electron app that starts the server as a child process.

The core types of `ontology` (Person, Message, Parcel and so on) are [designed](../design/core-types.md) but not built.

## Target layout

```
apps/
  web/            React app without server code: routes, components, client data layer
  server/         HTTP API, auth, chat, startup, and the `npx clanki` entry
  desktop/        Electron shell around the server
  mobile/         native iPhone app, built with Expo
packages/
  home/           where Clanki stores things: `~/.clanki` or `CLANKI_HOME`
  contracts/      Effect schemas and types shared by client and server
  client/         data for the web app and the phone app: requests, session, cache, live updates
  db/             Drizzle schema, migrations, opening and locking the database
  ontology/       the data model: entities, links, rows, validation, core types
  engine/         workflows: triggers, automations, steps, runs, and the job runner
  integrations/   external services that ship with Clanki, starting with Gmail
  providers/      AI vendors: sign-in, models and agent sessions
  oxlint-plugin/  the lint rules of this repository, which only the lint config loads
```

The product is called Clanki. The word "ontology", its old name, is only for the data model: this package, and the `ontology_` tables.

Packages are named `@clanki/*`. They export TypeScript source and have no build step of their own.

### Who may import whom

| Package        | May import                                             |
| -------------- | ------------------------------------------------------ |
| `home`         | nothing of ours                                        |
| `contracts`    | nothing of ours                                        |
| `client`       | `contracts`                                            |
| `db`           | `contracts`                                            |
| `ontology`     | `db`, `contracts`                                      |
| `engine`       | `ontology`, `db`, `contracts`, types of `providers`    |
| `integrations` | `engine`, `ontology`, `db`, `contracts`                |
| `providers`    | `home`, `contracts`                                    |
| `apps/server`  | all packages except `client`                           |
| `apps/web`     | `client`, `contracts`; reaches the server through HTTP |
| `apps/desktop` | `home`, `contracts`; it starts the server as a process |
| `apps/mobile`  | `client`, `contracts`; reaches the server through HTTP |

- Rows publish change events and the engine subscribes. `ontology` never knows about automations.
- The engine gets its AI provider as an argument. Integrations register job handlers and triggers with the engine, which never imports them.
- `client` holds what the web app and the phone app do with data. What differs between them, such as where the session is kept, each app hands to it. See [data in the apps](client.md).
- `apps/server` connects everything at startup. Only it reads the configuration and reports to Sentry. Packages get settings and an error callback as arguments.

### Where today's code goes

All code is in the place where it belongs.

## How today's code keeps to these rules

`pnpm check` runs [dependency-cruiser](https://github.com/sverweij/dependency-cruiser), which finds the file behind every import, including types and `import()`, and reports what the table above does not allow. The table is `mayImport` in `dependency-cruiser.config.ts`. A new package or app has to be added there before it may import anything. The same file keeps `node:` modules out of `contracts` and `client`, and Sentry and the web framework out of `packages/`. `pnpm vp run check:boundaries` runs only this check.

Pages use only `/api`, and the server sends the same empty page for each of them. The browser decides when to show the page that asks for a link. That protects nothing: the server checks the session of every API request.

- **Mail** is kept up to date by the services in `packages/integrations`. `MailSync` in `mail/mail-sync.ts` has the connected mailboxes, and `startMailboxes()` opens them after the cleanup at startup. `lib/mail.ts` of `apps/server` provides `MailSettings`: the mail provider, the credential store and the error callback. The job runner hands `runMailSyncJob()` the jobs that say that something changed. What differs per mail service is in `integrations/mail/provider.ts` of `contracts`, and all use of the IMAP library in the service `MailServer`, in `mail/connection.ts`, which tests replace.
- **The engine** gets a function that asks the AI provider as an argument of `executeAutomationRun()`, and the error callback in `subscribeAutomationsToRowEvents()` and `JobRunner.layer()`. The server makes the runner, with the handlers of all jobs, in `lib/jobs.ts` of `apps/server`.
- **Core type names** are in `ontology/types.ts` of `contracts`. An integration contract can only use those names.
- **`lib/runtime.ts`** of `apps/server` connects these at startup.

### How a request is answered

`answer()` in `server.ts` of `apps/server` gets every request, in this order:

1. The checks of the host and the origin. Files and pages come after them too.
2. The API, for every path that can be read as `/api`: the session, then the route. What has no route is a 404 in JSON.
3. The site: the build of `apps/web`, or Vite in development. The server does not know which pages exist, so it sends the page for `/nope` too, and the browser says that it is not found.

`bin/start.ts` and `bin/dev.ts` differ only in the site, and in that Vite loads the server again when its code changes. Both run from source. There is one process and one port in both, also for hot reload.

The page has one script of its own in it, which sets the theme before anything shows. The policy allows exactly that one, by its hash. Development has no policy for scripts, because Vite adds some.

No integration has its own trigger yet: Gmail writes rows, and automations react to those.

### Tables of entities

The rows of an entity `film` are in the table `entity_film`, so an entity can have any name without touching a table of Clanki or SQLite. `entityTableName()` in `entity-tables.ts` of `packages/db` is the only place that adds the prefix, and only SQL uses the result: the API, links, automations and external ids all use `film`. Never give a table or index of Clanki a name that starts with `entity_`.

### Row events

`subscribeToRowEvents()` in `events.ts` of `packages/ontology` takes a function that gets each event just before its row is written. It is an effect that returns statements for the same batch. So a row, its external id, its automation runs and their jobs are saved together or not at all. To give events the complete row, `rows.ts` works out the row, including its id, before writing it. Row writes therefore run one at a time.

Automations do not react to rows that an automation wrote.

## Remaining steps

One pull request or more per step, and the app works after each. Every step must pass `pnpm check` and the [smoke test](#smoke-test).

1. ~~**Make imports follow the rules, in place.**~~ Done.
2. ~~**Replace the server functions** with API endpoints and a session endpoint.~~ Done.
3. ~~**Extract `contracts`.**~~ Done.
4. ~~**Extract `db`**, with its migrations and the test database helper.~~ Done.
5. ~~**Extract `ontology`, then `engine`, then `integrations`,** each with its tests.~~ Done.
6. ~~**Use `packages/providers`.**~~ Done: it replaced TanStack AI, and chats moved from the browser's storage to the database.
7. ~~**Create `apps/server` and drop TanStack Start.**~~ Done.
8. **Settle on `~/.clanki`**, as described below. Done for the web server and desktop.
9. **Package for `npx clanki`.** Bundle the server with `vp pack`. Keep libSQL and the Grok SDK outside the bundle, because they find their binaries on disk, and leave source maps out. Also verify in CI: the packed file installs in an empty folder and starts.

   Decide two things before the first desktop installer:
   - **Where its profile goes.** `productName: "Clanki"` puts it in `~/Library/Application Support/Clanki`, which an unrelated app already uses on the owner's machine. The installed app needs a path of its own.
   - **How it starts the server.** The child process needs Electron's `RunAsNode` fuse, which hardened builds turn off. Either keep the fuse on, or start the server with `utilityProcess`.

Later and separately: offline caching.

## Decisions

- **No server rendering.** The HTML is a public, empty page, and TanStack Router shows the pages in the browser. The API protects the data.
- **AI runs on the user's own subscription,** signed in on the machine that runs the server. We use the `claude` installed there and do not ship it: it is 337 MB.
- **Provider sessions are our own small interface:** start, send, stream events, approve or deny a tool, stop. There is one adapter per vendor, on the SDK's own approval callbacks.
- **Clanki's home is `~/.clanki`,** or `CLANKI_HOME`:
  - `providers/<vendor>/`: AI sign-ins, shared by all checkouts and installed apps
  - `data/`: the database, `clanki.db`, and local secret of the web server, desktop and `npx clanki`. `credential-key` encrypts the credentials in that database
  - `logs/`
- **Every checkout uses `~/.clanki`** too. Git worktrees, where agents work, get their own `CLANKI_HOME` in `.env` from `scripts/setup-worktree.ts`; the app does not know about worktrees.
- **Credentials of other services are encrypted in the database,** by the store in `credentials.ts` of `packages/db`. Its key is a file next to the database, also for the desktop app: in the keychain of the system, `pnpm start` and `npx clanki` could not read it.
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
- Development servers of one checkout that run together need a Vite cache each, set with `CLANKI_VITE_CACHE`. One data folder still allows only one server.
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
