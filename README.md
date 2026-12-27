# Clanki

A personal assistant that works on your own data, and runs on your own computer.

- **Keep track of anything.** Make lists of what matters to you, such as books, parcels or people, and
  link them to each other.
- **Ask the assistant.** It looks things up in your data, and makes lists, automations and apps for you.
- **Automate.** When something is added, changed or deleted, Clanki can let AI read it, update your data
  or call another service. For example: save a parcel when a mail with a tracking number arrives.
- **Bring in your mail.** Clanki imports new mail from Gmail. It only reads your mailbox, and never
  sends or deletes mail.
- **Use it anywhere.** Clanki has a desktop app and an iPhone app, and works in your browser.

## Start

You need [pnpm](https://pnpm.io/installation) 11 or newer. In the folder of this project, run:

```bash
pnpm install
pnpm desktop
```

To use Clanki in your browser instead, quit the desktop app and run:

```bash
pnpm build
pnpm start
```

This prints a link that opens Clanki. It works once, and `pnpm clanki link` makes a new one. Keep it to
yourself: whoever opens it first can see and change all your data.

## Set up

Open Settings in Clanki to:

- **Turn on the assistant**, under Providers. Sign in with [Claude Code](https://claude.com/claude-code),
  which you install first, or with your Grok plan. The rest of Clanki works without one.
- **Connect Gmail**, under Integrations. This needs an
  [app password](https://myaccount.google.com/apppasswords) from Google.
- **Connect your phone or another computer**, under Account in the desktop app. Turn on Connect, or use
  [Tailscale](https://tailscale.com/download), and scan the code or copy the link. Connect asks you to
  sign in with Apple or Google, for one computer and up to 6 devices. The computer that runs Clanki has
  to stay on, with Clanki open.

## Apps

An app is a page of your own that shows your data, such as the parcels that are on the way. Ask for one
in a chat: "Make me an app with the parcels that arrive this week, grouped by carrier". You approve what
it will show, in words. The AI then writes the page and checks it, which can take a few minutes, and you
open it from the chat or under Apps, also on your iPhone. Ask in a chat to change or delete it as well. A
change replaces the page, and Clanki keeps no earlier versions.

The AI that writes the page gets those words and the names of your tables and columns, but none of what
is in them. Nothing is saved when the check finds something that a page does not need, such as a
link to a website.

You can also write a page yourself. Put it in the data folder as `apps/parcels/index.html`, with its name
in `apps/parcels/app.json` as `{ "name": "Parcels" }` if you like. Clanki does not check that page.

```html
<ul id="list"></ul>
<script>
  clanki.live(
    "SELECT shop, expected FROM entity_parcel WHERE arrived = ? ORDER BY expected",
    [false],
    (rows) => {
      document
        .getElementById("list")
        .replaceChildren(
          ...rows.map(({ shop, expected }) =>
            Object.assign(document.createElement("li"), { textContent: `${shop}: ${expected}` }),
          ),
        );
    },
  );
</script>
```

An app asks for its data with SQL for SQLite. The table of `parcel` is `entity_parcel`, and a yes or no
in it is `1` or `0`. The values for each `?` come in a list.

- `clanki.live(query, values, show)` calls `show` with the rows now, and again when they change, at most
  about once a second. When the query fails, Clanki shows why at the bottom of the page. Give a function
  as the fourth argument to do that yourself. The function that `clanki.live` gives back ends it, such as
  before you start another one because the user picked a filter.
- `await clanki.sql(query, values)` gives the rows once, and throws an error that says why it failed.

An app can read everything under Data, and change nothing. It cannot load a script, font or image from
elsewhere, and on the iPhone its links do nothing. In a browser and on the iPhone, a malicious app can
still [send your data out](https://github.com/clanki-ai/assistant/issues/362), and the check of the AI
can miss that, so only add pages that you trust.

## Your data

- Your data stays on your computer, in the folder `.clanki` in your home folder. To back it up, quit
  Clanki and copy that folder. Keep the copy private: it also gives access to your connected accounts.
- The account for Connect keeps your email address and which computer is connected. Connect cannot read
  what it carries, and you can delete the account at [account.clanki.ai](https://account.clanki.ai).
- When you connect a service on your phone, its sign-in returns to an address at account.clanki.ai. Your
  iPhone gives that straight to the app, so account.clanki.ai does not see it.
- Your messages to the assistant, and the data and mail that it or an automation reads with AI, go to
  the AI provider that you use.
- The assistant cannot read other files or run programs on your computer. It asks you before it makes or
  changes a list, an automation or an app. It saves notes for itself without asking, and you can read
  them in Settings, under Notes.
- The assistant cannot add, change or delete what is in your lists. Only the automations that you
  approved and the import of your mail do that.

[AGENTS.md](AGENTS.md) is for people and agents who work on the code.
