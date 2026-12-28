# Run Clanki from source

You need [Git](https://git-scm.com/downloads) and [pnpm](https://pnpm.io/installation) 11 or newer. Get
the code and install what it needs:

```bash
git clone https://github.com/clanki-ai/assistant.git
cd assistant
pnpm install
```

Start the desktop app:

```bash
pnpm desktop
```

To use Clanki in your browser instead, quit the desktop app and run:

```bash
pnpm build
pnpm start
```

This prints a link that opens Clanki. It works once, and `pnpm clanki link` makes a new one. Keep it to
yourself: whoever opens it first can see and change all your data. `pnpm clanki connect` turns on Connect
and shows a code for the Clanki app.

[AGENTS.md](../AGENTS.md) has the other commands, for work on the code.
