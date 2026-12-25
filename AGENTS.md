# Clanki

A self-hosted personal assistant that works on its owner's data: entities, rows and links, a chat
that can edit them, and automations that react to changes. It is being rebuilt as a monorepo
([#163](https://github.com/ruudandriessen/ontology/issues/163)); breaking changes are fine.

## Stack and commands

Vite+ (`vp`: Vite, Vitest, Oxlint and Oxfmt, set up in the root `vite.config.ts`), TanStack Start and
Router (React 19), Tailwind CSS 4, SQLite through libSQL and Drizzle, Better Auth, TanStack AI, Zod.
pnpm is the package manager and also downloads the Node version set in `package.json`.

```bash
pnpm install
pnpm dev               # https://clanki.localhost, or https://<branch>.clanki.localhost in a worktree
PORTLESS=0 pnpm dev    # http://localhost:3000, without the portless proxy
pnpm build && pnpm start
pnpm desktop           # the desktop app; `pnpm desktop:dev` with hot reload
pnpm db:generate       # write a SQL migration after changing the schema
pnpm generate-routes   # update routeTree.gen.ts when no dev server is running
```

Run these before every commit and push, and fix what fails:

```bash
pnpm check   # vp check (format, lint, types), knip, test; `pnpm fix` corrects what it can
             # knip runs twice: the second run ignores tests, so it finds code that only tests use
pnpm smoke   # uses the app in headless Chrome: `pnpm dev`, then `pnpm build && pnpm start`
```

`pnpm smoke dev` and `pnpm smoke start` run one of the two. `scripts/smoke.ts` lists the steps. It
uses a temporary home, ignores `.env`, also for the build it leaves in `dist`, and can run next to
your own server. Extend it when a change adds something that every user depends on.

## Run and verify your change

Data is in `~/.clanki` by default, and that is the owner's: never run anything on it. A worktree made by
T3 Code has its own `CLANKI_HOME` in its `.env`, from `scripts/setup-worktree.ts`. In a checkout
without that line, set `CLANKI_HOME` to a temporary folder before you start anything.

Every worktree also has its own address, so several servers can run at once. Start one with an empty
database and leave it running in the background:

```bash
CLANKI_HOME=$(mktemp -d) pnpm dev
```

This fails without a terminal while the portless proxy is not running, because port 443 needs a
password. Start the proxy on another port once, with `pnpm portless proxy start -p 1355 --skip-trust`,
and try again. Then create the only account and use its session, with `curl`:

```bash
url=$(pnpm --silent portless get clanki)
tmp=$(mktemp -d)
curl -k -c "$tmp/cookies" "$url/api/auth/sign-up/email" -H 'content-type: application/json' \
  -d '{"name":"Agent","email":"agent@local.test","password":"agent-password"}'
curl -k -b "$tmp/cookies" "$url/api/entities"
```

or in a headless browser. Here the account exists already, so this signs in:

```bash
ab() { pnpm --silent dlx agent-browser --ignore-https-errors "$@"; }
ab open "$url/login"
ab eval "fetch('/api/auth/sign-in/email', { method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'agent@local.test', password: 'agent-password' }) }).then((r) => r.status)"
ab open "$url/entities" && ab snapshot -i && ab errors && ab screenshot "$tmp/page.png"
ab close
```

T3 Code (`t3.json`) runs `scripts/setup-worktree.ts` in a new worktree, which installs dependencies,
and `scripts/teardown-worktree.ts` when a thread settles. That stops the worktree's servers and
deletes `node_modules` and builds, but keeps `.data`. `pnpm` commands install again when needed.

Stop the server when you are done.

### In the desktop app

Nothing below shows a window, and each worktree or `CLANKI_HOME` is a separate copy of the app.
A hidden app quits when the script that started it is gone.

```bash
pnpm --filter @clanki/desktop verify   # builds, creates an account and data, saves screenshots
```

To check your own change, write a script like `apps/desktop/scripts/verify.ts` with the helpers in
`harness.ts`. To look around by hand, start the app with a debugging port and connect to it:

```bash
export CLANKI_HOME=$(mktemp -d)        # required with --hidden, here or in .env
pnpm --filter @clanki/desktop start --hidden --remote-debugging-port=9333 &   # the built app
pnpm --filter @clanki/desktop dev --hidden --remote-debugging-port=9333 &     # or with hot reload
pnpm dlx agent-browser --cdp 9333 snapshot -i
```

Its server logs to `$CLANKI_HOME/logs`, or to the terminal with `dev`. Without a screen, as in CI,
put `xvfb-run -a` in front.

### Screenshots in the pull request

A pull request that changes what the user sees shows it before and after in its description, at the
same size and in the same state, and in light and dark when the theme matters. A new screen has only
an "after". Use the test account and made-up data, never real personal data.

Take "after" from your branch and "before" from a second worktree of `origin/main`, each with its own
`CLANKI_HOME`, with `agent-browser` as above:

```bash
git worktree add --detach "$tmp/main" origin/main   # then `pnpm install` and `pnpm dev` in it
ab set viewport 1280 800 && ab set media light && ab screenshot "$tmp/after.png"
```

Then publish them from your branch and paste the table it prints into the description:

```bash
pnpm --silent pr-screenshots --before "Login, light=$tmp/before.png" --after "Login, light=$tmp/after.png"
```

Repeat both options for more rows. The images go to the `pr-screenshots` branch, which is never
merged or deleted.

## Architecture

Read the [monorepo plan](docs/architecture/monorepo.md) before moving code or adding a package.

`apps/desktop` is an Electron shell that starts the server as a child process and shows it in a
window. Only its `src/server-location.ts` knows where the server is. The window shows untrusted mail:
its restrictions are in `src/security.ts` and `src/content-policy.ts`, and it has no preload or IPC.
The server then runs on Electron's Node, version 24 in Electron 45, and not on the workspace's Node 26.
Server code must work on both, and the types of `@types/node` do not warn about APIs that 24 lacks.

The app is one package, `apps/web` (`@clanki/web`), which will be split into `apps/*` and
`packages/*`. Run commands from the root: it holds the lint, format and test settings, and `.env` is
found there.

`packages/providers` (`@clanki/providers`) runs chats and automation steps on a vendor's own agent
(Claude, Grok), with only our tools. The app does not use it yet. Its `README.md` says which files
keep the agent in; its tests must still prove that after an SDK upgrade. They need `claude`
installed. State goes in `getClankiHome()` of `packages/home`, which every entry point uses.

Paths below are inside `apps/web`.

- `src/routes/_authenticated.tsx` is the app shell: `AppSidebar` next to the page. Settings are a
  dialog over any page (`?settings=<section>`); add a section to `src/components/settings/sections.ts`.
- `src/server.ts` handles requests. `src/lib/runtime.ts` opens the database, applies migrations and
  starts jobs. `bin/start.mjs` runs both in production, `vite.config.ts` in development.
- `src/config/` parses the environment. Server code reads settings with `getConfig()`, never
  `process.env`. Document them in `.env.example`.
- `src/lib/request-guard.ts` refuses unknown hosts and writes from other origins.
  `src/lib/auth-policy.ts` lists the only API paths that work without a session. New handlers also
  check it themselves with `runAuthenticatedApiHandler()`.
- Entity data has no owner column, so only one account may exist (`src/lib/auth.ts` and a trigger).
- `src/db/` holds the schema and `getDb()`. The server locks the data directory: one process each.
- `src/jobs/` runs background jobs from a table, at least once, so handlers must cope with repeats.
  Declare a `JobType`, add it with `enqueueJob()`, register its handler in `src/lib/runtime.ts`.
- `src/lib/ontology/` holds entities, links and rows. `rows.ts` publishes an event for each row it
  writes, and stores what subscribers return in the same batch. Write rows only through it.
- `src/lib/automations/` subscribes to those events, so a row is saved together with the runs it
  starts and their jobs. Each step's result is saved, so a resumed run skips finished steps.
- `src/lib/ai/index.ts` returns the model adapters of the provider in `AI_PROVIDER`.
- `src/lib/ai/providers/` runs a vendor's agent on the user's own sign-in, as a plain model that has
  only our tools: `chat()` runs those and asks for approval. After an SDK upgrade, `grok/grok.test.ts`
  must still prove that. `grok/tool-guard.ts` ends a run that uses any other tool.
- `src/lib/ai/tool-call-log.ts` records the calls of the model, because the browser posts the whole
  chat history. Only recorded calls run, once and with the recorded arguments.
- Parts of `src` will become packages, and may already only import what those packages may: see
  `docs/architecture/monorepo.md`. `scripts/package-boundaries.ts` checks it as a lint rule. Code for
  packages gets settings, the AI provider and an error callback as arguments.

## Conventions

- Parse unknown data (JSON, responses, request bodies, storage) with Zod, using `src/lib/zod/json.ts`
  and `schemas.ts` files next to the code. Infer types with `z.infer`; no hand-written guards or casts.
- Call `getDb()` inside handlers, not at module scope: the database opens when the server starts.
- Write several statements atomically with `db.batch()`. Get the id of a new row with `RETURNING`.
- `@tanstack/devtools-vite` must stay the first Vite plugin.
- `server.fs.deny` in `vite.config.ts` keeps the development server from sending secrets and data.
- Before larger router work, load its guide:
  `pnpm dlx @tanstack/intent load @tanstack/router-core#router-core`.

## Tests

Test observable behavior through public APIs: validation rules, security checks, error mapping,
parsing edge cases and logic that users would notice breaking. One test per behavior. Do not test:

- that an export, constant or type exists, or type inference, which the compiler covers
- copies of config or registry contents
- trivial pass-through helpers
- private helpers, unless they hold security-critical or easily broken logic not covered elsewhere

## Git

- Rebase on `origin/main`; never merge `main` into a branch.
- One commit per logical change, with a message that describes all of it. Fold fixes into the commit
  they belong to (`git commit --fixup`, `git rebase --autosquash`) before pushing, then push with
  `--force-with-lease`.
- Use [Conventional Commits](https://www.conventionalcommits.org/) in the imperative, with a subject
  under 72 characters: `feat(entities): add bulk delete`.
- Open or update a pull request only when the checks above pass on its latest commit.
