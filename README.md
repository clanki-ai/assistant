# Clanki

A personal assistant for your own data: define entities and links, edit rows, chat with an assistant
that can work on them, and automate what happens when rows change. It runs on your machine and keeps
everything in one SQLite file.

## Run it

You need [pnpm](https://pnpm.io/installation) 11 or newer. It downloads the right Node version itself.

```bash
pnpm install
pnpm build
pnpm start
```

It prints a link that opens Clanki in your browser. There is no account and no password: the link
works once, for a few minutes, and the browser stays connected until you do not use it for 30 days.
For another browser, or when the server runs in the background, make a new link:

```bash
pnpm clanki link
```

Keep the link to yourself: whoever opens it first sees all your data.

### As a desktop app

```bash
pnpm desktop
```

This opens Clanki in its own window, without a link, and runs the server for as long as the app is open. It uses the
same data as `pnpm start`, and reads settings from `~/.clanki/.env`. There is no installer yet.

### On your phone

This needs the desktop app and [Tailscale](https://tailscale.com/download), a private network between
your own devices, on both the computer and the phone.

1. Sign in to Tailscale on both, with the same account.
2. In the desktop app, open Settings and turn on "Reach Clanki from your phone over Tailscale".
3. Choose "Connect a phone or another computer" and scan the code with the camera of the phone. It works once, for 2
   minutes.

Tailscale gets a certificate for the address, which puts the name of your computer in a public list.
Only devices in your Tailscale network can open the address: Clanki never uses Tailscale Funnel. It
changes no other address that you serve with Tailscale, and removes its own while the app is closed.

To use another route, turn the switch off and enter an `https://` address that leads to the port of
Clanki. With `pnpm start`, set up the address yourself (`tailscale serve --bg <port>`), set
`PUBLIC_URL` to it and use `pnpm clanki link`, which then prints a code too. Settings also shows
every device that has access, and removes them.

### On another computer

The desktop app can use the Clanki of another computer, such as a Mac mini, instead of its own.

1. On the computer that runs Clanki, open Settings in the desktop app and turn on Connect or Tailscale.
2. Choose "Connect a phone or another computer" and copy the link. Without a screen,
   `pnpm clanki link --connect` prints one, once Connect is on.
3. On the other computer, choose "Connect to a server…" in the Server menu and paste the link.

Clanki then stops on that other computer. "Use this computer" in the same menu goes back to the
Clanki and the data there. The connection is kept in a file that only the keychain can open. On Linux,
this needs a keyring, such as GNOME Keyring or KWallet.

## Data

Everything lives in `~/.clanki`, whichever checkout you start (set `CLANKI_HOME` to change that).
The database and `local-secret` are in its `data` folder (or in `DATA_DIR`). Programs that can read
`local-secret` can use Clanki, so only your own user may read the file. `credential-key` encrypts
the keys of connected accounts in the database. Without it, you connect them again. Someone who has
both files can read those keys, so keep backups private. To back up, stop the server and copy the
directory. To start over, stop the server and delete it.

Only one server can use a data directory at a time, so quit the desktop app before `pnpm start`. Do
not delete `server.lock` while it runs: a second server could then start on the same data.

## Settings

Everything has a default. [`.env.example`](.env.example) lists the settings, including Sentry.

## Gmail

Connect it in the app, under Settings > Integrations. You need an
[app password](https://myaccount.google.com/apppasswords), for which 2-Step Verification must be on.
Clanki first imports your newest 50 messages, and then new mail within seconds.

An app password can read, send and delete all your mail. Clanki only reads: it opens the mailbox
read-only and downloads no attachments. Mail that you delete for good at Google is deleted here too.
Disconnecting deletes the stored password and keeps the imported mail. To make the password useless
everywhere, delete it at Google.

## AI

Chat and `run_agent` automation steps need an AI provider. The rest of the app works without one.

Choose one in the app, under Settings > Providers, and sign in there:

- **Claude** runs through [Claude Code](https://claude.com/claude-code), which must be installed on
  the server and signed in. Clanki uses whatever account Claude Code is signed in to. Signing out in
  Clanki signs out Claude Code too.
- **Grok** runs on your own Grok plan. The sign-in is kept in `~/.clanki`, separate from other apps,
  and lasts 90 days. To revoke it, delete the key named Clanki in your Grok account.

Chat messages, and the rows and mail the assistant reads for you, are sent to the provider. The
assistant gets only this app's tools: it cannot read files or run commands on your machine.

## Automations and background work

Automations and the import of mail run inside the server process. Their jobs are stored in the
database: they survive a restart, and failed ones are retried. A step that was interrupted runs again, so a
webhook can be called twice.

## Development

```bash
pnpm dev
```

This serves the app with hot reload at https://clanki.localhost, through
[portless](https://portless.sh). In a git worktree the branch comes first, such as
`https://my-branch.clanki.localhost`, so several checkouts can run at once. Each needs its own
`CLANKI_HOME`.

The first run asks for your password: portless listens on port 443 and adds a certificate authority
to your system so that browsers accept its certificates. To do without it, run `PORTLESS=0 pnpm dev`
and open the link it prints. If the address does not load, run `pnpm portless doctor`.

Without portless, or with `pnpm start`, Clanki runs on `http://127.0.0.1:3000`. Browsers send the
cookies of that address to every port, so another web server that you open on this machine receives
the one that opens Clanki. Do not open servers there that you do not trust. The name
`localhost` only leads to that address: it can also reach another program.

See [AGENTS.md](AGENTS.md) for the checks and rules.
