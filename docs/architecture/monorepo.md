# Monorepo

What each package and app may import is `mayImport` in [`dependency-cruiser.config.ts`](../../dependency-cruiser.config.ts). Rules that it cannot check:

- Rows publish change events and the engine subscribes. `ontology` never knows about automations.
- `apps/server` connects everything at startup, and gives the engine its AI provider and job handlers. Packages get settings and an error callback as arguments, and never read the configuration or report to Sentry.
- `apps/relay` is the only code for Cloudflare: the server has nothing of it, and nothing imports the relay. They share only the messages in `packages/contracts/src/connect/relay.ts`.
- The word "ontology", the old name of the product, is only for the data model: that package, and the `ontology_` tables.
- Never delete `pnpm-lock.yaml` to solve a conflict: a fresh resolve takes newer versions of everything. Take the version from `main` and run `pnpm install`.

## Decisions

- **No server rendering.** The HTML is a public, empty page. The API protects the data.
- **AI runs on the user's own subscription,** signed in on the machine that runs the server. We use the `claude` installed there and do not ship it: it is 337 MB. Still to check: whether Anthropic's terms allow personal subscriptions in other apps.
- **The key that encrypts credentials is a file next to the database,** also for the desktop app: in the keychain of the system, `pnpm start` and `npx clanki` could not read it.

## Things to know

- `@tanstack/devtools-vite` must stay the first Vite plugin. After changing how the client is built, check that the devtools are still absent from the production build.
- `pnpm smoke` does not go through portless, so check a change to that by hand. Behind portless the server sees `http:`, so redirects must be paths, not full addresses.
- In development, the network is never idle because of the devtools. Wait for an element instead.
- An app opened from the macOS Finder does not get the shell's `PATH`, so it may not find `claude`.

## Still to do

- **Package for `npx clanki`.** Bundle the server with `vp pack`. Keep libSQL and the Grok SDK outside the bundle, because they find their binaries on disk, and leave source maps out. Verify in CI that the packed file installs in an empty folder and starts.
- **Before the first desktop installer,** decide:
  - Where its profile goes. `productName: "Clanki"` puts it in `~/Library/Application Support/Clanki`, which an unrelated app already uses on the owner's machine.
  - How it starts the server. The child process needs Electron's `RunAsNode` fuse, which hardened builds turn off. Either keep the fuse on, or use `utilityProcess`.
- Later: offline caching.
