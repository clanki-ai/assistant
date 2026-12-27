# Clanki

A self-hosted personal assistant that works on its owner's data. It is being rebuilt
(issue #163), so breaking changes are fine.

## Commands

Run everything from the root.

```bash
pnpm install
pnpm dev               # asks for your password once, for HTTPS; `PORTLESS=0 pnpm dev` does not
pnpm build && pnpm start
pnpm desktop           # `pnpm desktop:dev` for hot reload
pnpm desktop:installer # the `.dmg` in `dist/desktop`; `--dir` for only the app, `--signed` to notarize
pnpm db:generate       # after changing the database schema
pnpm generate-routes   # after changing routes while no dev server runs
pnpm pr:check          # what your changes since `origin/main` need; `pnpm fix` corrects what it can
pnpm check             # the same with all tests
pnpm smoke             # `pnpm smoke dev` and `pnpm smoke start` run one half each
```

Run `pnpm pr:check` before every commit and push, and fix what fails. It includes uncommitted and new
files. CI runs `pnpm smoke` on every pull request, so run it yourself only when you change how the app
builds, starts or signs in, or `scripts/smoke.ts`.
Extend `scripts/smoke.ts` when a change adds something that every user depends on.

## Protect the owner

- `~/.clanki` is the default data folder and holds the owner's data. Never run anything on it.
- Give every worktree its own `CLANKI_HOME`: in its `.env`, or a temporary folder for each run.
- Show no windows on the owner's screen: start the desktop app with `--hidden`, browsers headless.
- Stop what you started when you are done, by pid. Never stop processes by name.
- Never read, copy or log the credentials of AI vendors.

## Run and verify your change

Passing checks are not enough: run the change and look at the result before you call it done. Verify
a server change with requests to a running server, a change the user sees in a headless browser, a
desktop change in the desktop app, and a native app change in the iOS Simulator. Say in the pull
request what you ran and what it showed.

Start a server with an empty database on a free port, let a headless browser in with a one-time link,
and look at a page:

```bash
export CLANKI_HOME=$(mktemp -d) PORT=4310; url=http://127.0.0.1:$PORT
PORTLESS=0 pnpm dev & pid=$!
curl -so /dev/null --retry 60 --retry-delay 1 --retry-connrefused "$url/connect"
ab() { pnpm --silent dlx agent-browser --session "clanki-$PORT" "$@"; }
ab open "$(pnpm --silent clanki link)"
ab open "$url/" && ab snapshot -i && ab errors && ab screenshot "$CLANKI_HOME/page.png"
ab close; kill $pid
```

For requests without a browser, trade the local secret of your own `CLANKI_HOME` for a session:

```bash
jq -Rc '{secret: .}' "$CLANKI_HOME/data/local-secret" | curl -sc "$CLANKI_HOME/cookies" \
  -H 'content-type: application/json' -d @- "$url/api/session"
curl -sb "$CLANKI_HOME/cookies" "$url/api/entities"
```

For the desktop app, start it hidden and connect to it once it is up:

```bash
CLANKI_HOME=$(mktemp -d) pnpm --filter @clanki/desktop start --hidden --remote-debugging-port=9333 & pid=$!
pnpm dlx agent-browser --session clanki-desktop --cdp 9333 snapshot -i
```

For the native app, build it, which takes minutes, and pair it with the server from above. `device` is
the `agent-device` command for a booted iPhone Simulator. Only changes to native code, plugins or
`app.config.ts` need a new build:

```bash
pnpm --filter @clanki/mobile build:simulator && device install ai.clanki.app.dev apps/mobile/build/Clanki.app
pnpm --filter @clanki/mobile start --port 8420 & metro=$!
curl -so /dev/null --retry 60 --retry-delay 1 --retry-connrefused http://127.0.0.1:8420/status
device open ai.clanki.app.dev --relaunch --metro-port 8420 && device wait text "Or paste a link"
device fill 'label="Pairing link"' "$(pnpm --silent clanki link)" --settle
device press 'label="Connect"' --settle && device press 'label="Yes, connect"' --settle
device wait 'label="New chat"' && device screenshot "$CLANKI_HOME/app.png"; kill $metro
```

A pull request that changes what the user sees shows it before and after, at the same size and in the
same state, and in light and dark when the theme matters. Take "before" from a second worktree of
`origin/main`. Use made-up data only. This publishes the images and prints a table for the description:

```bash
pnpm --silent pr-screenshots --before "Login, light=before.png" --after "Login, light=after.png"
```

## Rules

- Every API route needs a session and passes the Host and Origin checks. The only place for exceptions
  is `apps/server/src/lib/auth-policy.ts`.
- Parse unknown data (JSON, requests, responses, storage) with a schema and infer the types. No casts.
  Use Effect Schema. Only the desktop app and `packages/providers` still have schemas in Zod.
- Show errors with `ErrorAlert`, next to what failed, with a title that names it. Data that failed to
  load must never look empty, so never write `data ?? []`.
- Write rows only through the rows module, so that the automation runs they start are saved with them,
  and open apps hear of the change.
- Every `GET` endpoint names the topics of its answer (`packages/contracts/src/topics.ts`), or says
  that no topic can tell that it changed. The module that owns a write announces its topics once it is
  saved, never an API route, because the AI, jobs and other devices write without one.
- Write several statements atomically, in one `db.batch()`. `db.transaction()` throws, because it can
  lose writes after the database was busy.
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
- Background jobs run at least once, so handlers must cope with repeats.
- The AI may use only tools that run through Clanki's gate (`packages/providers/src/tool-gate.ts`),
  which includes the tools of connected MCP servers. A tool that needs approval runs only after a
  recorded approval, once, with the recorded input. The tests must still prove this after an AI SDK
  upgrade.
- The AI never connects an MCP server. `offer_server` only shows a card, and the owner connects there. It
  takes no address, because connecting calls the address, which could carry data away.
- An automation calls tools of MCP servers without the AI, so not through the gate. The owner approves
  the automation instead, and the card names the server from what is connected, never from what the AI
  says. A call that can have taken effect is never made again.
- The AI has two tools outside the gate, both of the vendor, in chats only, recorded and shown: web
  search and questions to the user. The AI must not open web addresses, because an address can carry
  the owner's data away.
- Each provider turns the question tool of its vendor into `chats/questions.ts` in `packages/contracts`.
  An answer never approves a call. Grok's SDK (1.7.0) refuses every question, so it has none.
- The page of an app is not trusted. All that it can ask of Clanki is in `methods` of
  `packages/client/src/data/apps.ts`, which may only read. Its policy, in
  `packages/contracts/src/apps/frame.ts`, does not stop every way to send data out (issue #362). The
  settings of the web view in `apps/mobile/src/components/app-view.tsx` close more of them on the phone.
- The notes of the AI reach it in a message, and only when the conversation may not have the current ones
  (`startTurn` in `lib/chats/turns.ts`). Never put them in the system prompt: a saved note would then
  make every chat miss the cache of the vendor. Only the AI writes them, so the API only reads.
- The AI only reads rows. Integrations write them, and the automations that the owner approved. Of a table
  with `managedBy`, only its integration adds and deletes rows and changes the columns with `isManaged`.
- Tables and columns explain themselves in their descriptions, so the system prompt names no table. The
  AI changes a description only with approval, because the writer of apps relies on it.
- An app is written by a model call of its own (`app-writer.ts` in `apps/server/src/lib/ai`), which gets
  the brief and the descriptions that the owner approved, and the names of columns. Never give it rows, or anything else of the
  chat, because text in a mail could then steer code that reads all data. Save no page that has not
  passed the audit, and never return its source to the chat.
- Read settings through the config module, never `process.env`. Document them in `.env.example`.
- Server code must also run on the older Node inside Electron, which the types do not check.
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

- Rebase on `origin/main`; never merge `main` into a branch.
- One commit per logical change, with a message that describes all of it. Fold fixes into the commit
  they belong to (`git commit --fixup`, `git rebase --autosquash`) before pushing, then push with
  `--force-with-lease`.
- Use [Conventional Commits](https://www.conventionalcommits.org/) in the imperative, with a subject
  under 72 characters: `feat(entities): add bulk delete`.
- Open or update a pull request only when `pnpm pr:check` passes on its latest commit.
- Name the area of an issue with labels, not with a prefix in its title. Pull requests get the same
  labels from `.github/labeler.yml`: update it when you add or move a package.
