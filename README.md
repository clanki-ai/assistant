# Ontology

A workspace for your own data: define entities and links, edit rows, chat with an assistant that
can work on them, and automate what happens when rows change. It runs on your machine and keeps
everything in one SQLite file.

## Run it

You need [Bun](https://bun.sh) to install and build, and Node 22.12 or newer to run.

```bash
bun install
bun run build
bun run start
```

Open http://localhost:3000 and create an account with an email and password. It is the only one:
every account would see all data, so sign-up closes after the first.

For development, `bun run dev` starts a server with hot reload on the same address and data.

## Data

The database and the generated auth secret live in `.data` (set `DATA_DIR` to change that).
Pending migrations are applied at startup. To back up, stop the server and copy the directory. To
start over, stop the server and delete it.

Only one server can use a data directory at a time. Do not delete `server.lock` while it runs: a
second server could then start on the same data.

## Settings

Everything has a default. [`.env.example`](.env.example) lists the settings, including Google
sign-in, the Gmail integration and Sentry.

No AI provider ships yet, so chat and `run_agent` automation steps report that none is configured.

## Automations and background work

Automations, Gmail push sync and the daily Gmail watch renewal run inside the server process. Jobs
are stored in the database: they survive a restart, failed ones are retried, and a daily run missed
while the server was down happens at the next start. A step that was interrupted runs again, so a
webhook can be called twice.

## Development

See [AGENTS.md](AGENTS.md) for the architecture, commands and conventions.
