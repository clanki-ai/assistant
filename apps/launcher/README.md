# Clanki as a server

Installs the server as a service and keeps it up to date, for the desktop app and for a computer without
it. [docs/run-a-server.md](../../docs/run-a-server.md) says how to
use it.

`install.sh` puts each version in `server/versions` of the data folder, with a link `current` to the one
in use. The programs find the data folder by where they are themselves. `clanki setup` makes a service
for launchd or systemd that runs `src/launcher.ts`, which starts the server as its child. The other
commands need the database, so `scripts/clanki.ts` of the server has them.

On a Mac the launcher also shows an icon in the menu bar, with `src/menu-bar.swift`. That program ends
with the launcher, so there is only an icon while Clanki runs. Building it needs Xcode or its command line
tools.

Most versions share one Node, by hard links. A release therefore has two archives for each system:
`install.sh` gets the one without Node when the version in use has the Node that it needs. Every version
still has all its files, so deleting one never breaks another.

The launcher looks for a new version every hour, and when an app opens Settings, About. It downloads
that with `install.sh --download`. It installs that when the server asks: for a user who chose "Restart
to update", or by itself at night, when nothing is busy (`lib/automatic-updates.ts` in `apps/server`).
Then it stops the server, copies the database, and starts the new version. When that works it changes
`current`. Otherwise it puts the copy back and starts the old version, as it also does after a power cut
halfway. Once the new server works, the launcher stops it and becomes the launcher of the new version, in
the same process, which starts the server again. Up to 0.1.15 the old launcher goes on until the next
start of the service. Either way the old launcher begins with the new server, so **a new server must work
with the launchers of older versions**:

- `describeVersion` in `src/paths.ts` says which files they need, and where.
- They read `clanki-server.json` of a release, which "Server release" writes.
- The server tells them `migrating`, `migrated` and `ready`, and sends what is in
  `packages/contracts/src/api/desktop-update.ts`.
- They copy `data/clanki.db`. Whatever else a new version changes in the data folder stays changed.

`pnpm server:archive` builds the archive for your own system in `dist/server`. To install that one, set
`CLANKI_DOWNLOAD_URL` to `file://` with the path of that folder, and run `install.sh` from it. This uses
your home folder, so set `HOME` and `CLANKI_HOME` to temporary folders. The service itself always
belongs to your user.

Error reports go to the project in Sentry of whoever builds the release, which is in the variables
`SENTRY_DSN`, `SENTRY_ORG` and `SENTRY_PROJECT` of the repository on GitHub, and the secret
`SENTRY_AUTH_TOKEN` for sourcemaps. Without them, a release reports nothing and does not ask its users.

Publishing a release on GitHub starts "Server release", which builds and tries the archive on every
system and adds them to the release. When that fails, run it again from the Actions tab with the tag.
A pull request tries only Linux x64. After a change to `service-files.ts` or anything else that differs
between systems, run it on your branch without a tag: this tries every system and publishes nothing.
