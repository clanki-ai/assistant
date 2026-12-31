# Clanki for the Mac

The desktop app runs Clanki's server on your Mac and shows it in a window. With a server that
[install.sh](../launcher/README.md) installed, it opens that one instead, and gets its address from
`clanki start`. [AGENTS.md](../../AGENTS.md) says how to run it from source.

## Start at login

An app in the Applications folder that runs the server starts when you log in. "Start when you log in"
in Settings, Account turns that off. macOS keeps that choice by the ID of the app, so a build with the ID of Clanki changes it for the installed
app too. To try it out, build with another `appId`. A hidden app and one from source leave it alone.

## Quit

While an installed app runs the server, quitting only closes its windows, and Clanki goes on in the menu
bar. "Stop Clanki" there stops it, and so does `kill`. An app from source just quits.

## Build the installer

```bash
pnpm desktop:installer
```

This writes a `.dmg`, and a `.zip` for updates, to `dist/desktop/installer`, for Apple Silicon. That
app only opens on the Mac that built it. With `--signed` it is signed with the Developer ID Application
certificate in your keychain and notarized by Apple, for which it needs `APPLE_API_KEY` (the path of
the `.p8` file), `APPLE_API_KEY_ID` and `APPLE_API_ISSUER` of an App Store Connect key.

## Release

Publishing a release on GitHub with a tag like `v0.4.0` starts "Release". It makes the release a
pre-release, builds the signed installer and the archives of the server, and adds them to it. Only then
does it become the latest release, which the site, `install.sh` and installed apps use. Until then they
keep to the one before it. A release that you publish as a pre-release stays one.

Leave the notes empty, and Claude writes them from the commits since the release before it. Notes that
are already there stay. The app shows them with the update. `pnpm desktop:notes` shows what they would
say now.

When a build fails, the release stays a pre-release. Choose "Re-run failed jobs" on that run of
"Release" in the Actions tab.

It uses these secrets of the repository: `CSC_LINK` (the certificate with its key as a `.p12` file, in
base64), `CSC_KEY_PASSWORD`, `APPLE_API_KEY` (the contents of the `.p8` file), `APPLE_API_KEY_ID` and
`APPLE_API_ISSUER`. The certificate ends on 26 January 2028. Make a new one before that, at
developer.apple.com under Certificates, and replace `CSC_LINK`.

The notes use `CLAUDE_CODE_OAUTH_TOKEN`, a token of a Claude subscription. `claude setup-token` makes
one, which ends after a year.

## Updates

An installed app looks for a newer release shortly after it starts, every hour and when the
Mac wakes. It downloads one without asking, and installs it when Clanki stops. The button at the
bottom of the sidebar shows the notes of the release and restarts to install it, and "Restart to
Update" in the menu does that right away. Until then a check
mark is there, with the version of the app as its tooltip.

An app that uses a server on another computer has its own version and update. The button at the bottom
of the sidebar and the one in Settings, About then update both: first the server, then the app.
"Restart to Update" in the menu is only about the app.

To try an update out, build two versions with `CLANKI_VERSION`, both signed, serve the folder of
the newer one over HTTP and start the older one with `CLANKI_UPDATE_FEED` set to that address.
