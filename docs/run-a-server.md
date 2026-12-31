# Run Clanki on a server

Clanki can run without its desktop app, on a Mac with an Apple chip or on Linux (x64 or arm64) with
systemd. You then use it from the Clanki app on your phone or another computer. This page is for people
who know their way around a terminal.

## Install

Run this as the user that Clanki should run as, not as root:

```bash
curl -fsSL https://clanki.ai/server.sh | sh
clanki setup
```

`clanki setup` starts Clanki and keeps it running, also after a restart. It then turns on Connect, asks
you to sign in on any device, and shows a code to scan with the Clanki app. If your terminal does not
find `clanki`, use `~/.local/bin/clanki`.

- **On a Mac**, Clanki runs while you are logged in. For a Mac without a screen, turn on automatic login.
- **On Linux**, setup may ask you to run one command with `sudo`, which lets Clanki run while you are
  logged out.
- **To use Claude**, open Settings → AI in Clanki and choose "Set up". This installs
  [Claude Code](https://claude.com/claude-code) on that computer, for which it needs `curl` and `bash`.

## Use

| Command            | What it does                                                 |
| ------------------ | ------------------------------------------------------------ |
| `clanki connect`   | Shows a code for another device                              |
| `clanki link`      | Gives a link for a browser on that computer. It works once   |
| `clanki setup`     | Starts Clanki again, for example after you changed a setting |
| `clanki uninstall` | Removes Clanki, but not your data                            |

Your data is in `~/.clanki`, with Clanki itself in the folder `server` there. A backup can leave that
folder out. For another place, set `CLANKI_HOME` when you run the install script.

You can also install the desktop app on that computer. It opens the Clanki that runs there. On a Mac
without Clanki, "Use this computer" in the app installs it the same way.

On a Mac, the icon of Clanki in the menu bar shows that it runs. "Stop Clanki" there stops it until you
log in again, open the desktop app or run `clanki setup`.

## Update

Clanki downloads new versions by itself, and installs them between 3:00 and 5:00 at night, in the time
zone of that computer. When a chat or an automation is still busy, it tries again later. You can turn
this off in Settings → About, in the Clanki app on your phone or in the desktop app. To install a new
version at once, choose "Restart to update" there. When the new version does not start,
Clanki goes back to the one you had, with your data as it was. You can also run the two commands from
[Install](#install) again. Your devices stay connected.

## Settings and problems

Clanki uses port 3000 on that computer, or another one in `~/.clanki/.env` when the desktop app installed
it. To change that, write `PORT=3001` in `~/.clanki/.env` and run
`clanki setup`. [.env.example](../.env.example) has the other settings. When something does not work,
look in `~/.clanki/logs/server.log`.
