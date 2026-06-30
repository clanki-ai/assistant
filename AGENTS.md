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

## Scaffold command

```bash
npx @tanstack/cli@latest create my-tanstack-app --agent --tailwind --add-ons drizzle,cloudflare
```

Post-scaffold wiring:

```bash
npx @tanstack/intent@latest install --map
npx @tanstack/intent@latest list
```

## Stack

| Layer           | Choice                                                     |
| --------------- | ---------------------------------------------------------- |
| Framework       | TanStack Start (React 19)                                  |
| Router          | TanStack Router (file-based)                               |
| Styling         | Tailwind CSS v4 (`@tailwindcss/vite`)                      |
| ORM             | Drizzle ORM (SQLite / Cloudflare D1)                       |
| Deployment      | Cloudflare Workers (`@cloudflare/vite-plugin` + Wrangler)  |
| Package manager | **bun** (`bun.lock`)                                       |
| Template        | Blank (no example/demo routes)                             |
| Agent skills    | TanStack Intent (`npx @tanstack/intent@latest load <use>`) |

## Environment variables

Copy `.env.example` to `.env` for local development. Wrangler loads `.env` into the Worker runtime during `bun run dev`. Do not use `.dev.vars` alongside `.env` — Wrangler ignores `.env` when `.dev.vars` exists.

| Variable                 | Required               | Notes                                                                 |
| ------------------------ | ---------------------- | --------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`     | Local + production     | `openssl rand -base64 32`; use `wrangler secret put` in prod          |
| `BETTER_AUTH_URL`        | Local only             | `http://localhost:3000` in `.env`; production URL in `wrangler.jsonc` |
| `GOOGLE_CLIENT_ID`       | Local + production     | Google OAuth client ID                                                |
| `GOOGLE_CLIENT_SECRET`   | Local + production     | Google OAuth client secret                                            |
| `CLOUDFLARE_ACCOUNT_ID`  | Remote migrations only | For optional `d1-http` Drizzle Kit ops against production D1          |
| `CLOUDFLARE_DATABASE_ID` | Remote migrations only | From `bunx wrangler d1 create primary`                                |
| `CLOUDFLARE_D1_TOKEN`    | Remote migrations only | Cloudflare API token with D1 edit permission                          |

D1 is bound as `primary` in `wrangler.jsonc`. Access it in server code via `getDb()` (`src/db/index.ts`), which reads `env.primary` from `cloudflare:workers`.

Client-exposed vars must use the `VITE_` prefix. On Workers, prefer `import { env } from 'cloudflare:workers'` or read `process.env` inside server handlers (not at module scope).

## Commands (bun)

```bash
bun install          # install dependencies
bun run dev          # dev server on :3000
bun run build        # production build
bun run preview      # preview production build
bun run test         # vitest
bun run deploy       # build + wrangler deploy
bun run cf-typegen         # generate worker env types (D1 binding)
bun run db:generate        # drizzle-kit generate SQL migrations
bun run db:migrate         # apply migrations to local D1
bun run db:migrate:remote  # apply migrations to remote D1
```

## Deployment (Cloudflare Workers)

1. `bunx wrangler d1 create primary` — paste `database_id` into `wrangler.jsonc`
2. `bunx wrangler login`
3. `bun run db:migrate:remote` — apply schema to production D1
4. Deploy: `bun run deploy`

`wrangler.jsonc` points `main` to `@tanstack/react-start/server-entry` with `nodejs_compat`. The Cloudflare Vite plugin is registered in `vite.config.ts` with `viteEnvironment: { name: 'ssr' }`.

## Architecture

- **Routes**: `src/routes/` — file-based routing; `src/routeTree.gen.ts` is auto-generated (`bun run generate-routes`).
- **Root shell**: `src/routes/__root.tsx` — HTML document, `HeadContent`, `Scripts`, layout chrome.
- **Router factory**: `src/router.tsx` — `getRouter()` with typed `Register` module augmentation.
- **Database**: `src/db/schema.ts` + `src/db/index.ts` — SQLite schema; `getDb()` returns a Drizzle D1 client (`drizzle-orm/d1`).
- **Migrations**: `drizzle-kit generate` writes SQL to `./drizzle`; `wrangler d1 migrations apply` applies them.
- **Config**: `drizzle.config.ts` (sqlite dialect); D1 binding in `wrangler.jsonc`.
- **Runtime validation**: Use **Zod** for all runtime checks on unknown or external data (`JSON.parse`, `fetch` responses, request bodies, localStorage). Define schemas in colocated `schemas.ts` files (or next to the consumer), infer TypeScript types with `z.infer`, and parse via `schema.safeParse` / shared helpers in `src/lib/zod/json.ts`. Do not hand-roll `typeof` / `in` type guards for structured data.

Load `@tanstack/start-client-core#start-core` and `@tanstack/start-client-core#start-core/deployment` before changing hosting, SSR, or server/client boundaries.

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
bun run cf-typegen
bun run typecheck
bun run lint
bun run format:check
bun run knip
bun run test
bun run build
```

If formatting or lint auto-fixes change files, stage those changes and include them in the same commit (or amend the previous commit when fixing the latest one). Re-run the suite after fixes until everything passes.

`bun run check` runs typecheck, lint, format check, knip, and test — still run `cf-typegen` and `build` as well (see `.github/workflows/ci.yml`). Every PR open or update must be backed by a green run of this full suite on the branch tip.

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
- `fix(chat): handle empty Workers AI response`
- `docs: document local D1 development setup`
- `chore: bump wrangler to 4.x`

Use imperative mood in the subject (`add`, not `added`). Keep the subject under ~72 characters; put detail in the body when needed.

## Known gotchas

1. **D1 transactions**: D1 does not support SQL `BEGIN`/`COMMIT`; use Drizzle's `db.batch()` for multi-statement atomicity.
2. **`getDb()` in server code only**: Call `getDb()` inside server functions, loaders, or API handlers — not at module scope. The D1 binding is per-request via `cloudflare:workers`.
3. **`process.env` on Workers**: Module-scope `process.env.X` is `undefined` on Workers; use `env` from `cloudflare:workers`.
4. **Route tree**: After adding/removing route files, run `bun run generate-routes` (or restart dev — the plugin usually regenerates).
5. **Devtools plugin order**: `@tanstack/devtools-vite` must stay **first** in the Vite `plugins` array.
6. **Intent skills**: Run `npx @tanstack/intent@latest load <package>#<skill>` before substantial library-specific work; do not guess patterns covered by shipped skills.
7. **Runtime validation**: Always validate unknown/external data with Zod — never use manual type guards or `as` casts for JSON, API responses, or storage payloads. Prefer `z.infer<typeof schema>` as the source of truth for types.

## Next steps

1. Run `bun run db:generate` then `bun run db:migrate` for local D1 schema.
2. Create remote D1 (`bunx wrangler d1 create primary`), update `database_id` in `wrangler.jsonc`, run `bun run db:migrate:remote`.
3. Customize `src/routes/index.tsx` and layout components.
4. Add routes under `src/routes/`; use `getDb()` inside server functions (`createServerFn`) for DB access.
5. Run `bunx wrangler login` and deploy when ready.

## Cursor Cloud specific instructions

### Runtime

This repo uses **Bun** (`bun.lock`). Ensure `~/.bun/bin` is on `PATH` (installed via `curl -fsSL https://bun.sh/install | bash` if missing).

### Starting the dev server

`wrangler.jsonc` sets `"remote": true` on the D1 binding, so `bun run dev` without auth tries to open a remote proxy session and fails with “You must be logged in…”. For local development in Cloud Agent VMs (no Wrangler OAuth), force local bindings:

```bash
export CLOUDFLARE_VITE_FORCE_LOCAL=true
bun run dev
```

Then apply schema to the **local** D1 (stored under `.wrangler/state/v3/d1/`):

```bash
bun run db:migrate
```

With `CLOUDFLARE_VITE_FORCE_LOCAL=true`, ontology APIs (`/api/entities`, rows, links) use this local database. The **Workers AI** binding still calls Cloudflare remotely; chat (`/api/chat`) needs `bunx wrangler login` or `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`.

### Signing in locally (no Google OAuth)

In dev mode the `/login` page shows a **"Dev sign-in (local only)"** button when the D1 binding is local. It signs in via email/password and needs no `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`. It provisions a fixed dev user (`dev@local.test`) on first use, so it only works after `bun run db:migrate` has applied the auth schema to local D1.

Because `wrangler.jsonc` sets `"remote": true` on the D1 binding, you must start dev with `CLOUDFLARE_VITE_FORCE_LOCAL=true` (see above) or the button is hidden and `ensureDevUser` refuses to run — otherwise provisioning would write into remote production D1. The button, its server functions, and the email/password provider are gated by `import.meta.env.DEV` (plus localhost and local-D1 runtime checks) and are dead-code-eliminated from production builds (`bun run build` / `bun run preview`). Google OAuth remains the only sign-in method in production.

### Verification commands

Same commands as [Pre-commit checks](#pre-commit-checks) — run them before every commit and before opening or updating a PR. See `package.json` and `.github/workflows/ci.yml`.

Before every PR create or update, also follow [PR branch history](#pr-branch-history): rebase onto `main`, fold review fixes with amend/rebase (no stacked fix commits), and `git push --force-with-lease`.

Quick smoke test while dev is running on `:3000`:

```bash
curl http://localhost:3000/api/entities
```

### Long-running processes

Use a named tmux session (e.g. `vite-dev-local`) for `bun run dev`; do not rely on one-shot background shells.
