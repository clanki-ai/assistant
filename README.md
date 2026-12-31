# Clanki

A personal assistant that works on your own data, and runs on your own computer.

- **Keep track of anything.** Clanki keeps lists of what matters to you, such as books, parcels or
  people, and links them to each other.
- **Ask the assistant.** It looks things up in your data, and makes lists, automations and apps for you.
- **Automate.** At a set time, or when something in a list changes, Clanki can let AI read it, update
  your lists, notify your phone or use another service. For example: save a parcel when a mail with a
  tracking number arrives.
- **Bring in your mail.** Clanki imports your latest mail from Gmail, and new mail when it arrives. It
  only reads your mailbox, and never sends or deletes mail.
- **Use it on your other devices.** Your phone and other computers can use the same Clanki.

## Start

You need a Mac with an Apple chip (M1 or newer) and macOS 14 or newer.

1. Open the [latest version](https://github.com/clanki-ai/assistant/releases/latest) and download the
   file that ends in `.dmg`.
2. Open that file, and drag Clanki to Applications.
3. Open Clanki. It keeps itself up to date.

You can also [run Clanki from source](docs/run-from-source.md), which is for people who know their way
around a terminal.

## Set up

Open Settings in Clanki to:

- **Turn on the assistant**, under AI. Sign in with [Claude Code](https://claude.com/claude-code), which
  you install first, or with your Grok plan. The rest of Clanki works without one.
- **Connect Gmail and other services**, such as Notion or Todoist, under Connections. Gmail needs
  an [app password](https://myaccount.google.com/apppasswords) from Google.
- **Connect your phone or another computer**, under Account on the computer that runs Clanki. That
  computer has to stay on. There are two ways:
  - **Connect** works with the Clanki app, on up to 6 devices. You sign in with Apple or Google.
  - **[Tailscale](https://tailscale.com/download)** also works in a browser. You install it on both
    devices.

The iPhone app is still in a private test, so you cannot download it yet. Until then, use Tailscale and
the browser on your phone.

## Apps

An app is a page of your own that shows your data, such as the parcels that are on the way. Ask for one
in a chat: "Make me an app with the parcels that arrive this week, grouped by carrier". You first see
what it will show, and approve that. Making it can take a few minutes. You then find it under Apps.

To change or delete an app, ask in a chat as well. Clanki does not keep the earlier version.

An app can see everything in your lists, but cannot change it. The AI that makes an app does not see
what is in your lists, and Clanki checks the app before it saves it. That check can miss something, and a
malicious app can send your data to someone else. So only use apps that you trust, and be careful with
one that somebody gives you.

If you know HTML, you can also [write an app yourself](docs/apps.md).

## Your data

- Your data stays on your computer, in the folder `.clanki` in your home folder. Keep a copy of it
  private: it also gives access to your connected accounts.
- To back it up, choose "Stop Clanki" in the menu bar of your Mac and copy that folder. Then open Clanki
  again.
- To remove Clanki from your Mac, run `~/.local/bin/clanki uninstall` in the app Terminal, and delete the
  app. Your data stays until you delete the folder.
- The account for Connect keeps your email address and which computer is connected. Connect cannot read
  what it carries, and you can delete the account at [account.clanki.ai](https://account.clanki.ai).
- When you connect a service on your phone, its sign-in returns to an address at account.clanki.ai. Your
  iPhone gives that straight to the app, so account.clanki.ai does not see it.
- Your messages to the assistant, and the data and mail that it or an automation reads with AI, go to
  the AI company that you use.
- The assistant cannot read other files or run programs on your computer. It asks you before it makes or
  changes a list, an automation or an app. It also asks before it changes something in a connected
  service, unless you chose "Always allow" for that. In most services that Clanki lists, it looks things
  up without asking. You can change that for each service in Settings. It saves notes for itself without asking, and you can read them in
  Settings, under Notes.
- The assistant cannot add, change or delete what is in your lists. Only the automations that you
  approved and the import of your mail do that.

[AGENTS.md](AGENTS.md) is for people and agents who work on the code.
