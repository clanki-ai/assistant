# Clanki as a server

Runs the server without the desktop app. [docs/run-a-server.md](../../docs/run-a-server.md) says how to
use it.

`install.sh` puts each version in `server/versions` of the data folder, with a link `current` to the one
in use. The programs find the data folder by where they are themselves. `clanki setup` makes a service
for launchd or systemd that runs `src/launcher.ts`, which starts the server as its child. The other
commands need the database, so `scripts/clanki.ts` of the server has them.

`pnpm server:archive` builds the archive for your own system in `dist/server`. To install that one, set
`CLANKI_DOWNLOAD_URL` to `file://` with the path of that folder, and run `install.sh` from it. This uses
your home folder, so set `HOME` and `CLANKI_HOME` to temporary folders. The service itself always
belongs to your user.

Publishing a release on GitHub starts "Server release", which builds and tries the archive on every
system and adds them to the release. When that fails, run it again from the Actions tab with the tag.
