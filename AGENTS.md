<!-- intent-skills:start -->

# Skill mappings - load `use` with `npx @tanstack/intent@latest load <use>`.

skills:

- when: "Install TanStack Devtools, pick framework adapter (React/Vue/Solid/Preact), register plugins via plugins prop, configure shell (position, hotkeys, theme, hideUntilHover, requireUrlFlag, eventBusConfig). TanStackDevtools component, defaultOpen, localStorage persistence."
  use: "@tanstack/devtools#devtools-app-setup"
- when: "Publish plugin to npm and submit to TanStack Devtools Marketplace. PluginMetadata registry format, plugin-registry.ts, pluginImport (importName, type), requires (packageName, minVersion), framework tagging, multi-framework submissions, featured plugins."
  use: "@tanstack/devtools#devtools-marketplace"
- when: "Build devtools panel components that display emitted event data. Listen via EventClient.on(), handle theme (light/dark), use @tanstack/devtools-ui components. Plugin registration (name, render, id, defaultOpen), lifecycle (mount, activate, destroy), max 3 active plugins. Two paths: Solid.js core with devtools-ui for multi-framework support, or framework-specific panels."
  use: "@tanstack/devtools#devtools-plugin-panel"
- when: "Handle devtools in production vs development. removeDevtoolsOnBuild, devDependency vs regular dependency, conditional imports, NoOp plugin variants for tree-shaking, non-Vite production exclusion patterns."
  use: "@tanstack/devtools#devtools-production"
- when: "Two-way event patterns between devtools panel and application. App-to-devtools observation, devtools-to-app commands, time-travel debugging with snapshots and revert. structuredClone for snapshot safety, distinct event suffixes for observation vs commands, serializable payloads only."
  use: "@tanstack/devtools-event-client#devtools-bidirectional"
- when: "Create typed EventClient for a library. Define event maps with typed payloads, pluginId auto-prepend namespacing, emit()/on()/onAll()/onAllPluginEvents() API. Connection lifecycle (5 retries, 300ms), event queuing, enabled/disabled state, SSR fallbacks, singleton pattern. Unique pluginId requirement to avoid event collisions."
  use: "@tanstack/devtools-event-client#devtools-event-client"
- when: "Analyze library codebase for critical architecture and debugging points, add strategic event emissions. Identify middleware boundaries, state transitions, lifecycle hooks. Consolidate events (1 not 15), debounce high-frequency updates, DRY shared payload fields, guard emit() for production. Transparent server/client event bridging."
  use: "@tanstack/devtools-event-client#devtools-instrumentation"
- when: "Configure @tanstack/devtools-vite for source inspection (data-tsd-source, inspectHotkey, ignore patterns), console piping (client-to-server, server-to-client, levels), enhanced logging, server event bus (port, host, HTTPS), production stripping (removeDevtoolsOnBuild), editor integration (launch-editor, custom editor.open). Must be FIRST plugin in Vite config. Vite ^6 || ^7 only."
  use: "@tanstack/devtools-vite#devtools-vite-plugin"
- when: "Step-by-step migration from Next.js App Router to TanStack Start: route definition conversion, API mapping, server function conversion from Server Actions, middleware conversion, data fetching pattern changes."
  use: "@tanstack/react-start#lifecycle/migrate-from-nextjs"
- when: "React bindings for TanStack Start: createStart, StartClient, StartServer, React-specific imports, re-exports from @tanstack/react-router, full project setup with React, useServerFn hook."
  use: "@tanstack/react-start#react-start"
- when: "Implement, review, debug, and refactor TanStack Start React Server Components in React 19 apps. Use when tasks mention @tanstack/react-start/rsc, renderServerComponent, createCompositeComponent, CompositeComponent, renderToReadableStream, createFromReadableStream, createFromFetch, Composite Components, React Flight streams, loader or query owned RSC caching, router.invalidate, structuralSharing: false, selective SSR, stale names like renderRsc or .validator, or migration from Next App Router RSC patterns. Do not use for generic SSR or non-TanStack RSC frameworks except brief comparison."
  use: "@tanstack/react-start#react-start/server-components"
- when: "Framework-agnostic core concepts for TanStack Router: route trees, createRouter, createRoute, createRootRoute, createRootRouteWithContext, addChildren, Register type declaration, route matching, route sorting, file naming conventions. Entry point for all router skills."
  use: "@tanstack/router-core#router-core"
- when: "Route protection with beforeLoad, redirect()/throw redirect(), isRedirect helper, authenticated layout routes (\_authenticated), non-redirect auth (inline login), RBAC with roles and permissions, auth provider integration (Auth0, Clerk, Supabase), router context for auth state."
  use: "@tanstack/router-core#router-core/auth-and-guards"
- when: "Automatic code splitting (autoCodeSplitting), .lazy.tsx convention, createLazyFileRoute, createLazyRoute, lazyRouteComponent, getRouteApi for typed hooks in split files, codeSplitGroupings per-route override, splitBehavior programmatic config, critical vs non-critical properties."
  use: "@tanstack/router-core#router-core/code-splitting"
- when: "Route loader option, loaderDeps for cache keys, staleTime/gcTime/ defaultPreloadStaleTime SWR caching, pendingComponent/pendingMs/ pendingMinMs, errorComponent/onError/onCatch, beforeLoad, router context and createRootRouteWithContext DI pattern, router.invalidate, Await component, deferred data loading with unawaited promises."
  use: "@tanstack/router-core#router-core/data-loading"
- when: "Link component, useNavigate, Navigate component, router.navigate, ToOptions/NavigateOptions/LinkOptions, from/to relative navigation, activeOptions/activeProps, preloading (intent/viewport/render), preloadDelay, navigation blocking (useBlocker, Block), createLink, linkOptions helper, scroll restoration, MatchRoute."
  use: "@tanstack/router-core#router-core/navigation"
- when: "notFound() function, notFoundComponent, defaultNotFoundComponent, notFoundMode (fuzzy/root), errorComponent, CatchBoundary, CatchNotFound, isNotFound, NotFoundRoute (deprecated), route masking (mask option, createRouteMask, unmaskOnReload)."
  use: "@tanstack/router-core#router-core/not-found-and-errors"
- when: "Dynamic path segments ($paramName), splat routes ($ / \_splat), optional params ({-$paramName}), prefix/suffix patterns ({$param}.ext), useParams, params.parse/stringify, pathParamsAllowedCharacters, i18n locale patterns."
  use: "@tanstack/router-core#router-core/path-params"
- when: "validateSearch, search param validation with Zod/Valibot/ArkType adapters, fallback(), search middlewares (retainSearchParams, stripSearchParams), custom serialization (parseSearch, stringifySearch), search param inheritance, loaderDeps for cache keys, reading and writing search params."
  use: "@tanstack/router-core#router-core/search-params"
- when: "Non-streaming and streaming SSR, RouterClient/RouterServer, renderRouterToString/renderRouterToStream, createRequestHandler, defaultRenderHandler/defaultStreamHandler, HeadContent/Scripts components, head route option (meta/links/styles/scripts), ScriptOnce, automatic loader dehydration/hydration, memory history on server, data serialization, document head management."
  use: "@tanstack/router-core#router-core/ssr"
- when: "Full type inference philosophy (never cast, never annotate inferred values), Register module declaration, from narrowing on hooks and Link, strict:false for shared components, getRouteApi for code-split typed access, addChildren with object syntax for TS perf, LinkProps and ValidateLinkOptions type utilities, as const satisfies pattern."
  use: "@tanstack/router-core#router-core/type-safety"
- when: "TanStack Router bundler plugin for route generation and automatic code splitting. Supports Vite, Webpack, Rspack, and esbuild. Configures autoCodeSplitting, routesDirectory, target framework, and code split groupings."
  use: "@tanstack/router-plugin#router-plugin"
- when: "Core overview for TanStack Start: tanstackStart() Vite plugin, getRouter() factory, root route document shell (HeadContent, Scripts, Outlet), client/server entry points, routeTree.gen.ts, tsconfig configuration. Entry point for all Start skills."
  use: "@tanstack/start-client-core#start-core"
- when: "Server-side authentication primitives for TanStack Start: session cookies (HttpOnly, Secure, SameSite, \_\_Host- prefix), session read/issue/destroy via createServerFn and middleware, OAuth authorization-code flow with state and PKCE, password-reset enumeration defense, CSRF for non-GET RPCs, rate limiting auth endpoints, session rotation on privilege change. Pairs with router-core/auth-and-guards for the routing side."
  use: "@tanstack/start-client-core#start-core/auth-server-primitives"
- when: "Deploy to Cloudflare Workers, Netlify, Vercel, Node.js/Docker, Bun, Railway. Selective SSR (ssr option per route), SPA mode, static prerendering, ISR with Cache-Control headers, SEO and head management."
  use: "@tanstack/start-client-core#start-core/deployment"
- when: "Isomorphic-by-default principle, environment boundary functions (createServerFn, createServerOnlyFn, createClientOnlyFn, createIsomorphicFn), ClientOnly component, useHydrated hook, import protection, dead code elimination, environment variable safety (VITE\_ prefix, process.env)."
  use: "@tanstack/start-client-core#start-core/execution-model"
- when: "createMiddleware, request middleware (.server only), server function middleware (.client + .server), context passing via next({ context }), sendContext for client-server transfer, global middleware via createStart in src/start.ts, middleware factories, method order enforcement, fetch override precedence."
  use: "@tanstack/start-client-core#start-core/middleware"
- when: "createServerFn (GET/POST), validator (Zod or function), useServerFn hook, server context utilities (getRequest, getRequestHeader, setResponseHeader, setResponseStatus), error handling (throw errors, redirect, notFound), streaming, FormData handling, file organization (.functions.ts, .server.ts)."
  use: "@tanstack/start-client-core#start-core/server-functions"
- when: "Server-side API endpoints using the server property on createFileRoute, HTTP method handlers (GET, POST, PUT, DELETE), createHandlers for per-handler middleware, handler context (request, params, context), request body parsing, response helpers, file naming for API routes."
  use: "@tanstack/start-client-core#start-core/server-routes"
- when: "Server-side runtime for TanStack Start: createStartHandler, request/response utilities (getRequest, setResponseHeader, setCookie, getCookie, useSession), three-phase request handling, AsyncLocalStorage context."
  use: "@tanstack/start-server-core#start-server-core"
- when: "Programmatic route tree building as an alternative to filesystem conventions: rootRoute, index, route, layout, physical, defineVirtualSubtreeConfig. Use with TanStack Router plugin's virtualRouteConfig option."
  use: "@tanstack/virtual-file-routes#virtual-file-routes"
- when: "Load environment variables from a .env file into process.env for Node.js applications. Use when configuring apps with secrets, setting up local development environments, managing API keys and database uRLs, parsing .env file contents, or populating environment variables programmatically. Always use this skill when the user mentions .env, even for simple tasks like \"set up dotenv\" — the skill contains critical gotchas (encrypted keys, variable expansion, command substitution) that prevent common production issues."
  use: "dotenv#dotenv"
- when: "Use dotenvx to run commands with environment variables, manage multiple .env files, expand variables, and encrypt env files for safe commits and CI/CD."
use: "dotenv#dotenvx"
<!-- intent-skills:end -->

# Project context

## Stack

| Layer           | Choice                                                     |
| --------------- | ---------------------------------------------------------- |
| Framework       | TanStack Start (React 19)                                  |
| Router          | TanStack Router (file-based)                               |
| Styling         | Tailwind CSS v4 (`@tailwindcss/vite`)                      |
| Database        | Local SQLite file through libSQL and Drizzle ORM           |
| Runtime         | Node (`bin/start.mjs`, served by srvx)                     |
| Package manager | **bun** (`bun.lock`), also runs scripts; no `bun:*` APIs   |
| Template        | Blank (no example/demo routes)                             |
| Agent skills    | TanStack Intent (`npx @tanstack/intent@latest load <use>`) |

## Environment variables

All settings are optional and documented in `.env.example`. `src/config/index.ts` parses them; read settings through `getConfig()`, not `process.env`. The dev server and `bin/start.mjs` load `.env`. Browser code only sees variables with the `VITE_` prefix, fixed at build time.

## Commands

```bash
bun install          # install dependencies
bun run dev          # dev server on http://localhost:3000
bun run build        # production build
bun run start        # run the production build with Node
bun run test         # vitest
bun run db:generate  # generate a SQL migration from the schema
```

## Architecture

- **Routes**: `src/routes/` — file-based routing; `src/routeTree.gen.ts` is auto-generated (`bun run generate-routes`).
- **Root shell**: `src/routes/__root.tsx` — HTML document, `HeadContent`, `Scripts`, layout chrome.
- **Router factory**: `src/router.tsx` — `getRouter()` with typed `Register` module augmentation.
- **Server**: `src/server.ts` is the fetch handler. `src/lib/runtime.ts` opens the database, applies migrations and starts background jobs. `bin/start.mjs` serves the build with Node; `vite.config.ts` starts the same runtime in development.
- **Request checks**: `src/lib/request-guard.ts` refuses unknown hosts and writes from other origins. `src/lib/auth-policy.ts` lists the only API paths that work without a session; new handlers also check it themselves with `runAuthenticatedApiHandler()`.
- **Config**: `src/config/` — environment parsing and the generated auth secret.
- **Database**: `src/db/` — `schema.ts`, `openDatabase()` and `getDb()`. One file, `ontology.db`, in the data directory (`.data` by default). WAL mode, foreign keys enforced. The server locks the directory, so only one process can use it.
- **Migrations**: `bun run db:generate` writes SQL to `./drizzle`; the server applies pending ones at startup.
- **Jobs**: `src/jobs/` — job runner on the `jobs` table with retries, leases and recurring schedules. Declare a `JobType`, add it with `enqueueJob()`, and register its handler in `src/lib/runtime.ts`. Delivery is at least once, so handlers must cope with being repeated.
- **Automations**: writing a row stores a run and its job in one batch. `src/lib/automations/run.ts` executes the steps and saves each result, so a resumed run skips finished steps.
- **AI**: `src/lib/ai/index.ts` returns TanStack AI text adapters for chat and automations from the provider in `AI_PROVIDER`. Register providers there.
- **Auth**: Better Auth with email and password, plus Google when configured. Entity data is not scoped per user, so only one account may exist (`src/lib/auth.ts` and a database trigger).
- **Runtime validation**: Use **Zod** for all runtime checks on unknown or external data (`JSON.parse`, `fetch` responses, request bodies, localStorage). Define schemas in colocated `schemas.ts` files (or next to the consumer), infer TypeScript types with `z.infer`, and parse via `schema.safeParse` / shared helpers in `src/lib/zod/json.ts`. Do not hand-roll `typeof` / `in` type guards for structured data.

`src/config`, `src/db`, `src/jobs` and `src/lib/ai/index.ts` are meant to become packages: keep TanStack Start imports out of them.

Load `@tanstack/start-client-core#start-core` before changing hosting, SSR, or server/client boundaries.

### Testing

Write tests for **observable behavior** — validation rules, security gates, error mapping, parsing edge cases, and business-logic branches that would break user-facing contracts if wrong.

Do **not** add tests that:

- Assert an export, constant, or type exists (`toBeDefined`, `typeof x === "function"`, or assigning a value and reading it back)
- Exercise TypeScript narrowing or generic inference at runtime (`chat-tools.test.ts`-style “typing” tests — `tsc` already covers this)
- Mirror hardcoded config or registry contents (e.g. “reserved names equals `['email', 'person']`”, or membership in a `Set` of function names)
- Cover trivial pass-through helpers (`return isDev`, `return !cursorBefore`, `${name}_id`) with no non-obvious logic
- Duplicate the same mapping or classification in multiple test files — keep one canonical test per behavior

Prefer testing through public APIs and user-visible outcomes. Skip tests for private helpers unless they encode security-critical or easy-to-regress logic that is not covered elsewhere.

## Git workflow

When syncing feature branches with `main` or resolving merge conflicts, **always use rebase** — never merge `main` into the feature branch.

```bash
git fetch origin main
git rebase origin/main
# resolve conflicts, then:
git add <resolved-files>
git rebase --continue
# after a successful rebase, update the remote branch:
git push --force-with-lease
```

### Pre-commit checks

**Always** run the full CI-equivalent check suite and fix any failures **before** `git commit`, **before opening a PR**, and **before updating a PR** (pushing new commits or refreshing the description). Do not commit broken code or open/update a PR and rely on CI to catch failures.

```bash
bun run typecheck
bun run lint
bun run format:check
bun run knip
bun run test
bun run build
```

If formatting or lint auto-fixes change files, stage those changes and include them in the same commit (or amend the previous commit when fixing the latest one). Re-run the suite after fixes until everything passes.

`bun run check` runs typecheck, lint, format check, knip, and test — still run `build` as well (see `.github/workflows/ci.yml`). Every PR open or update must be backed by a green run of this full suite on the branch tip.

### Commit hygiene

Keep branch history **clean and linear**. **Do not** keep stacking new commits — rewrite history as part of every commit/push cycle, not only right before opening a PR.

Before you run `git commit`, decide where the change belongs:

- **Amend** when it extends or fixes work you just committed (typos, lint, tests, review follow-ups): `git commit --amend` (use `--no-edit` when the message still fits)
- **New commit** only when the change is a distinct, reviewable unit of work (a separate feature, refactor, or fix that stands on its own)
- **Squash / rebase** when the branch has accumulated fixup or WIP commits — fold them **before every push**, not deferred to PR time

**Avoid** leaving commits like `fix tests`, `address review`, `wip`, or `lint` on the branch. Either amend them into the commit they fix or squash them with `git rebase -i --autosquash` before pushing.

After rewriting history on a pushed branch, update the remote with `git push --force-with-lease`.

### PR branch history

Before **creating** or **updating** a PR, the branch must have clean, linear history:

1. **Rebase onto latest `main`** — `git fetch origin main && git rebase origin/main`
2. **Fold review fixes into the commits they belong to** — amend or `git rebase -i --autosquash`; never leave separate `fix review`, `address feedback`, or follow-up commits on the branch
3. **One self-describing commit per logical change** — each commit message must fully describe what it does (subject + body when helpful); squash feat/refactor/fix chains that ship together into one commit
4. **Force-push rewritten branches** — `git push --force-with-lease` after every history rewrite

Do not push incremental fix commits to an open PR and leave them for review — clean up locally first, re-run the full check suite on the rewritten tip, then push.

### Fixup / rebase workflow

Use fixup commits while iterating on an earlier commit, then **always** fold them before you push:

```bash
# while iterating on an earlier commit:
git add <files>
git commit --fixup=<commit-hash-or-ref>

# before every push (not only before opening a PR):
git rebase -i --autosquash origin/main
# or, on a feature branch:
git rebase -i --autosquash main
git push --force-with-lease
```

Treat history cleanup as part of the commit step: if `git log` shows fixup/WIP commits or multiple tiny commits for one change, rebase before pushing.

### Conventional commits

Write commit messages in [Conventional Commits](https://www.conventionalcommits.org/) format:

```
<type>[optional scope]: <description>

[optional body]
```

Common types: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`, `ci`, `build`, `perf`.

Examples:

- `feat(entities): add bulk delete API`
- `fix(chat): handle empty model response`
- `docs: document local development setup`
- `chore: bump drizzle-orm to 0.46`

Use imperative mood in the subject (`add`, not `added`). Keep the subject under ~72 characters; put detail in the body when needed.

## Known gotchas

1. **Atomic writes**: Use Drizzle's `db.batch()` to write several statements atomically.
2. **`getDb()` in server code only**: Call `getDb()` inside server functions, loaders, or API handlers — not at module scope. The database opens when the server starts.
3. **Raw SQL**: `db.all()` returns plain row objects. Get the id of a new row with `RETURNING`.
4. **Route tree**: After adding/removing route files, run `bun run generate-routes` (or restart dev — the plugin usually regenerates).
5. **Devtools plugin order**: `@tanstack/devtools-vite` must stay **first** in the Vite `plugins` array.
6. **Intent skills**: Run `npx @tanstack/intent@latest load <package>#<skill>` before substantial library-specific work; do not guess patterns covered by shipped skills.
7. **Runtime validation**: Always validate unknown/external data with Zod — never use manual type guards or `as` casts for JSON, API responses, or storage payloads. Prefer `z.infer<typeof schema>` as the source of truth for types.

## Local development notes

- The first visit to `/login` creates the account with an email and password; no Google credentials are needed. Point `DATA_DIR` at a temporary directory to test with an empty database.
- Entities, rows, links and webhook automations work without an AI provider. Chat and `run_agent` steps need one.
- Run the [pre-commit checks](#pre-commit-checks) before every commit and before opening or updating a PR, and follow [PR branch history](#pr-branch-history).
- In cloud VMs, make sure `~/.bun/bin` is on `PATH`, and use a named tmux session (e.g. `vite-dev-local`) for `bun run dev`.
