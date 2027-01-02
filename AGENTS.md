# Clanki

A self-hosted personal assistant that works on its owner's data. It is being rebuilt
(issue #163), so breaking changes are fine.

## Commands

Run everything from the root.

```bash
pnpm install
pnpm dev               # asks for your password once, for HTTPS; `PORTLESS=0 pnpm dev` does not
pnpm build && pnpm start
pnpm try               # runs your change in the background, to look at it; see below
pnpm desktop           # `pnpm desktop:dev` for hot reload
pnpm desktop:installer # the `.dmg` in `dist/desktop`; `--dir` for only the app, `--signed` to notarize
pnpm desktop:notes     # has Claude write what the notes of the next release would say
pnpm server:archive    # the server without the desktop app, in `dist/server`; see `apps/launcher`
pnpm db:generate       # after changing the database schema
pnpm generate-routes   # after changing routes while no dev server runs
pnpm pr:check          # what your changes since `origin/main` need; `pnpm fix` corrects what it can
pnpm check             # the same with all tests
pnpm smoke             # `pnpm smoke dev` and `pnpm smoke start` run one half each
```

Between edits, `pnpm vp test run --sinceLastRun` runs only the tests that your last edit can break.

Run `pnpm pr:check` before every commit and push, and fix what fails. It includes uncommitted and new
files. Run it without a pipe, which hides the exit code: its output is short, and names a log with the
rest. CI runs `pnpm smoke` on every pull request, so run it yourself only when you change how the app
builds, starts or signs in, or `scripts/smoke.ts`.
Extend `scripts/smoke.ts` when a change adds something that every user depends on.

## Protect the owner

- `~/.clanki` is the default data folder and holds the owner's data. Never run anything on it.
- Give every worktree its own `CLANKI_HOME`: in its `.env`, or a temporary folder for each run. After
  `git worktree add`, run `node scripts/setup-worktree.ts` in it, which T3 Code does for its own.
- Show no windows on the owner's screen: start the desktop app with `--hidden`, browsers headless.
- Stop what you started when you are done, by pid. Never stop processes by name.
- Never read, copy or log the credentials of AI vendors.

## Run and verify your change

Passing checks are not enough: run the change and look at the result before you call it done. Verify
a server change with requests to a running server, a change the user sees in a headless browser, a
desktop change in the desktop app, and a native app change in the iOS Simulator. Say in the pull
request what you ran and what it showed.

Wait for what you need, never for a fixed time: `--retry-connrefused` of `curl`, `wait` of `device` and
`agent-browser`, or a background command, which reports by itself when it ends. A guessed `sleep` is
either too long or too short.

`pnpm try` starts a server with an empty database in the background and prints its address, a one-time
link, a file with cookies and its log. Look at a page in a headless browser, or make requests:

```bash
pnpm try               # again for a new link; `pnpm try --before` also starts `origin/main`
ab() { pnpm --silent dlx agent-browser --session "$(basename "$PWD")" "$@"; }
ab open "<link>" && ab open "<address>/"
ab snapshot -i && ab errors && ab screenshot .data/page.png; ab close
curl -b "<cookies>" "<address>/api/entities"
pnpm try stop          # also deletes the data
```

For the desktop app, start it hidden and connect to it once it is up:

```bash
CLANKI_HOME=$(mktemp -d) pnpm --filter @clanki/desktop start --hidden --remote-debugging-port=9333 & pid=$!
abd() { pnpm --silent dlx agent-browser --session clanki-desktop --cdp 9333 "$@"; }
abd find role button click --name "Use this computer"   # it asks at the first start
abd snapshot -i
```

From source, the app has its own server, which stops with it. The packaged app installs Clanki as a
service, like `clanki setup`. A user has only one, whatever `HOME` is, so do this only while
`launchctl print gui/$(id -u)/ai.clanki.server` finds nothing: otherwise you stop that of the owner.
Never turn on Tailscale there, because it is the real one. Build both, one after the other, and start
the app with `HOME`, `CLANKI_HOME` and `CLANKI_DOWNLOAD_URL` as `apps/launcher/README.md` says. Run
`clanki uninstall` with the same variables when you are done.

For the native app, get a build and pair it with a new link of `pnpm try`. `device` is the
`agent-device` command for a booted iPhone Simulator. `build:simulator` reuses the app of any worktree
with the same native code. Otherwise it builds one, which takes minutes, after any other build on this
Mac. Run it again only after changes to native code, packages, plugins or `app.config.ts`. `reinstall`
also makes the app forget the server it was paired with:

```bash
pnpm --filter @clanki/mobile build:simulator && device reinstall ai.clanki.app.dev apps/mobile/build/Clanki.app
pnpm --filter @clanki/mobile start --port 8420 & metro=$!
curl -so /dev/null --retry 60 --retry-delay 1 --retry-connrefused http://127.0.0.1:8420/status
device open ai.clanki.app.dev --relaunch --metro-port 8420 && device wait text "Or paste a link"
device fill 'label="Pairing link"' "<link>" --settle
device press 'label="Connect"' --settle && device press 'label="Yes, connect"' --settle
device wait 'label="Message Clanki…"' && device screenshot .data/app.png; kill $metro
```

A pull request that changes what the user sees shows it before and after, at the same size and in the
same state, and in light and dark when the theme matters. Take "before" from the server that
`pnpm try --before` adds. Use made-up data only. This publishes the images and prints a table for the
description:

```bash
pnpm --silent pr-screenshots --before "Login, light=before.png" --after "Login, light=after.png"
```

## Rules

- Every API route needs a session and passes the Host and Origin checks. `defineRoute` checks who calls it.
  The only place for exceptions is `apps/server/src/lib/auth-policy.ts`.
- A session is of the owner, or of a guest: a member of a space, who may only read what the owner put in
  it. Every route refuses guests, unless `auth-policy.ts` lists it as `guest`. Its handler then gets a
  `reach` and must keep to it. Tell a guest nothing of what is outside, not even that it exists.
- A route handler returns an Effect of the plain data. Only for another status than 200 it returns
  `apiSuccess(data, 201)`, and for `notJson` a `Response`.
- Parse unknown data (JSON, requests, responses, storage) with a schema and infer the types. No casts.
  Use Effect Schema. Only `packages/providers` still has schemas in Zod.
- Show errors with `ErrorAlert`, next to what failed, with a title that names it. Data that failed to
  load must never look empty, so never write `data ?? []`.
- Text in the app is short and free of jargon, for people who are not technical.
- Write no code for hypothetical problems: no guards, states or options for cases that cannot happen or
  that nobody needs yet.
- Leave the README alone unless asked. It describes the product for its users, not internal details.
- Every setting is an `Item` in a `SettingsGroup`: a title, and below it one card with a line between its
  settings. Put no button, text or card without a title around it, and a button for the whole group in
  its `action`. Only the list of integrations differs.
- The module that owns a write announces its topics once it is saved, never an API route, because the
  AI, jobs and other devices write without one.
- Server code uses Effect 4. Follow `lib/chats/turns.ts` in `apps/server`, and trust
  `apps/server/node_modules/effect/AGENTS.md` over what you remember: version 4 renamed a lot.
- An error that becomes a response extends `AppError`, which is never reported. One that must be
  reported extends `Error`. A failed query is a defect.
- A check that protects something fails, instead of answering false. Never catch or ignore that.
- The layer of a service must not begin work: it is built before `startRuntime()` has cleaned up after
  the previous run.
- Never count on a vendor's SDK to stop when asked. Own the process or promise it started, and give
  each step of ending it a time limit.
- The errors of a mail library can hold a password. Make one of your own, without it as the `cause`.
- The web app and the phone app get and change data with `packages/client`. Follow `data/chats.ts`
  there. A write updates the queries it touches itself, because the user can leave before the answer.
- The AI may use only tools that run through Clanki's gate (`packages/providers/src/tool-gate.ts`),
  except web search and questions to the user. The tests must still prove this after an AI SDK upgrade.
- An answer to a question of the AI never approves a call.
- A tool of a connected server runs without asking only when the owner allowed it, or when a service of
  the catalog with `freeReads` labels it as read-only. Anyone can write such a label, so it counts for
  nothing else. Give a service `freeReads` only after checking its tools as described there.
- An address can carry the owner's data away. So `read_page` asks first for one that the AI wrote or
  changed, and `lib/known-addresses.ts` decides which it did not: never count text there that the AI can
  shape, such as a note, a brief or the result of a query. It never connects an MCP server, and never
  passes the address of one.
- What the AI types on a website can carry the owner's data away too. So `fill` always asks, and `click` and
  `press_key` ask once for each website in a chat (`lib/approved-websites.ts`), because a page can show a
  keyboard. An approved website never covers a new address that the AI writes there, and what a page in that
  browser says never makes an address known: it can repeat what was typed.
- Only background tasks that a chat started have the tools to use a website. It takes many steps, and the owner
  must be able to go on talking in the meantime.
- The step `use_website` of an automation clicks and types without asking, because its AI has nothing to give
  away: it gets the goal, the values that the owner approved, and the pages. It names a value to type and
  never writes one. Give it no tools, no other data, and no result of an earlier step.
- Never put a page at `MCP_RETURN_URL` that passes the sign-in of an MCP server on: a stranger could then
  send someone the sign-in of their own Clanki, and get the access.
- The AI only reads rows. Integrations write them, and the automations that the owner approved.
- Read rows of entities with `listRows()` or `runEntityQuery()`, never on the connection of the server,
  where a slow read stops everything. Only a write may look there for the current state.
- An AI step of an automation works while nobody looks, on text from outside. It may look up rows only in
  the `tables` that the owner approved with the step. Give it no tool that can carry data away.
- The system prompt names no table, because tables and columns explain themselves in their descriptions.
- The page of an app is not trusted, and may only read. Never give its writer rows or anything else of
  the chat, because text in a mail could then steer code that reads all data.
- Whatever runs code or pages that we do not trust does so in the VM of `packages/vm`, which reaches only
  public addresses. Data that goes in can still leave over the internet. Try it with
  `pnpm --filter @clanki/vm run-in-vm uname -a`, which first downloads some 300 MB.
- Read settings through the config module, never `process.env`. Document them in `.env.example`.
- `dependency-cruiser.config.ts` enforces which package may import which. Packages get settings and an
  error callback from `apps/server`: they never read the configuration or report to Sentry.
- Behind portless the server sees `http:`, so redirect to paths, not full addresses. `pnpm smoke` does
  not go through portless.
- Upgrade `@effect/tsgo` together with `vite-plus`: it brings its own build of Oxlint.
- Never delete `pnpm-lock.yaml` to solve a conflict, which updates everything. Take the one from `main`
  and run `pnpm install`.

## Tests

Test observable behavior through public APIs: validation rules, security checks, error mapping,
parsing edge cases and logic that users would notice breaking. One test per behavior. Do not test:

- that an export, constant or type exists, or type inference, which the compiler covers
- copies of config or registry contents
- trivial pass-through helpers
- private helpers, unless they hold security-critical or easily broken logic not covered elsewhere

## Git

- Rebase only for a conflict or when you need something from `main`, not because it moved. To update a
  branch, rebase on `origin/main`; never merge `main` into it.
- One commit per logical change, with a message that describes all of it. Fold fixes into the commit
  they belong to (`git commit --fixup`, `git rebase --autosquash`) before pushing, then push with
  `--force-with-lease`.
- Use [Conventional Commits](https://www.conventionalcommits.org/) in the imperative, with a subject
  under 72 characters: `feat(entities): add bulk delete`.
- Versions follow semver: no major version without a breaking change.
- Open or update a pull request only when `pnpm pr:check` passes on its latest commit.
- Merge pull requests by rebase; GitHub refuses squash here. One in a stack needs `stack: true` in
  `pull_request_merge`, or `PUT /repos/{owner}/{repo}/pulls/{number}/merge-async` with
  `merge_method=rebase`. Both also merge every open pull request below it.
- Name the area of an issue with labels, not with a prefix in its title. Pull requests get the same
  labels from `.github/labeler.yml`: update it when you add or move a package.
