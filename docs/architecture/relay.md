# Relay design

How a Clanki server at home can be reached from outside, for step 5 (Connect) of [#163](https://github.com/ruudandriessen/ontology/issues/163). This is a design: nothing here is built or deployed yet.

Clanki runs on the user's own machine, often without a public address. The relay is a small hosted service at `connect.clanki.ai`. Each server keeps one outgoing connection to it, and the relay passes three things along that connection. They are built in this order:

1. **Webhooks** from other services to an integration on the server.
2. **Phone notifications** that say "something new" and nothing more.
3. **Remote access** to the server from a phone or another computer.

The relay is optional. Without it, everything on the machine keeps working.

## Decisions

- **The relay is not trusted with content.** It holds no password, session or data of a Clanki server, and cannot sign in to one. It does see a webhook for a moment while passing it on.
- **A key pair is the identity.** A server proves itself by signing a challenge. The first version has no accounts.
- **Linking is one click**, or one command on a server without a screen. Nothing connects before that; after it, the server connects at every start.
- **Stored webhooks are encrypted to the server's key**, in the EU, for at most 7 days.
- **One Worker and one Durable Object per server.** No Postgres, no Clerk, no queue, no tunnels.
- **Remote access starts with Tailscale.** Later the relay passes on an end-to-end encrypted stream.
- **The server knows no Cloudflare.** It speaks HTTPS and WebSocket to the address in `RELAY_URL`, so anyone can run another relay.

## Names

| Address                                                     | For                                                                       |
| ----------------------------------------------------------- | ------------------------------------------------------------------------- |
| `wss://connect.clanki.ai/v1/server`                         | the connection of a server; the API and later sign-in are under `/v1` too |
| `https://hooks.clanki.ai/v1/<server>/<address>/<proof>`     | webhooks, one address per integration                                     |
| `connect-preview.clanki.ai`, `hooks-preview.clanki.ai`      | the preview stage                                                         |
| `localhost`, or the developer's own `workers.dev` if needed | the personal stage, without a name in our zone                            |

**Webhooks get their own hostname**, next to `connect` and not under it:

- **Cookies.** `connect` may later have a sign-in. A cookie set for `connect.clanki.ai` and its subdomains would also go to `hooks.connect.clanki.ai`, but never to `hooks.clanki.ai`.
- **Origin.** Strangers choose what arrives at `hooks`. It answers only with a status and an empty body, never sets a cookie, sends no CORS headers and never echoes input. So there is no page to attack or to use for phishing.
- **Abuse.** Reports, firewall rules and rate limits can target `hooks` without hitting `connect`. This helps only partly: blocklists may still flag all of `clanki.ai`, which is why `hooks` must never serve content.

The Worker checks the hostname before the path, so neither name answers for the other. The relay tells the server which webhook address to use, so another relay may use one hostname for both.

**What must stay apart.** Subdomains are separate origins but the same _site_ to a browser: a page on one can set cookies for all of `clanki.ai`, and `SameSite` does not protect one from another.

- `clanki.ai` is marketing only: no sign-in, no session cookie, no API. Analytics and other outside scripts stay there.
- Sessions on any subdomain use `__Host-` cookies, and every change checks the `Origin` header. Marketing is never an allowed origin.
- A future hosted app gets its own hostname, such as `app.clanki.ai`, and never shares one with marketing or the relay.
- Anything that shows users' content, such as uploaded files or a web page per server, gets **another domain**, not a subdomain. That also keeps an abuse report away from our own names.

## Identity and linking

On the first link, the server makes two key pairs in private files in its data folder, next to the secrets it already has:

- a **signing key** (Ed25519), which proves who it is. The server's ID is the hash of its public half, so no registry has to say which key belongs to which ID.
- an **encryption key** (X25519), to which the relay encrypts webhooks. The signing key signs its public half.

**Proof.** The server opens the WebSocket. The relay sends a random challenge, and the server signs it together with the relay's address, its ID and its encryption key. The signature is useless for another connection or relay. Everything after that travels over the proven connection. T3 instead signs every HTTP request (DPoP), which needs clocks and a table of used proofs. We need neither, because all commands use the one connection.

**Linking.** The desktop app and the web page have the same button, "Connect", in Settings. A headless server uses `pnpm clanki relay link`, which asks the running server to do it. No code to copy and no browser needed.

**A copied data folder** has the same keys. The newest connection wins. The older server is told so, stops retrying and shows "Connected from another copy of this data".

**Unlinking** deletes everything the relay has for that server: keys, addresses, stored webhooks and later push tokens. Webhook addresses stop working at once. The server then deletes its keys, so linking again gives a new ID and new addresses. If the relay cannot be reached, the server unlinks locally, and tells the user that the relay deletes its part after 180 days without a connection. A server that lost its data folder is cleaned up the same way.

### Later: a Connect account

The first version needs no account, because the relay does nothing that needs to know a person. An account becomes useful when a phone must find "my servers" without a link or QR code. Then:

- An account proves who someone is, and lists the servers and devices they linked. It holds no name of a space, no membership and no role: those stay in the server's own tables.
- An existing server is added to an account by its signing key and a click on the server. Its ID and addresses stay.
- **The server decides who gets in.** It maps the account to one of its own people and issues its own session, as in [#193](https://github.com/ruudandriessen/ontology/pull/193). A new device also needs approval on the server or on a device that already has access. So a hacked relay or account is not enough to get in.

### How this fits pairing (step 2)

Pairing with a link or QR code works without the relay: the link carries the server's address and a one-time token. It should carry the server's ID from the start, and the device should make its own key and register it when pairing. Then remote access can later connect the two by keys they already exchanged, without trusting the relay to introduce them. Listing and revoking devices stays on the server.

## 1. Webhook inbox

```
sender ──HTTPS──> Worker ──> object of this server ──WebSocket──> server ──> job
                               └─ stores it, encrypted, if the server is away
```

**The address** has the server's ID, a random address ID and a proof: a MAC over both, made with a key that only the relay has. The Worker checks the proof before it wakes anything, so guesses cost almost nothing. The object then checks that the address still exists. An address belongs to one integration and can be replaced or revoked. The relay does not know which integration or space it is for. Two senders that compare addresses can see they talk to the same server.

**The envelope** has a version, a delivery ID, the address ID, the time of arrival, the method, the query, the headers and the exact bytes of the body. The bytes must be exact because senders sign them. Cookies, hop-by-hop headers and those that Cloudflare adds are removed. The object encrypts the envelope to the server's key with HPKE ([RFC 9180](https://www.rfc-editor.org/rfc/rfc9180)), and binds it to the server's ID. We use an existing library for this, and never our own construction.

**Delivery:**

1. If the server is connected and nothing is waiting, the object sends the envelope right away.
2. The server saves the delivery ID and the job in one `db.batch()`, then acknowledges.
3. The object answers `202` to the sender. Nothing was stored in the relay.
4. Without an acknowledgement within 5 seconds, or when the server is away, the object stores the envelope and then answers `202`. It sends stored envelopes, oldest first, once the server is back, and deletes each when acknowledged.

A sender hears "accepted" only when the server or the relay has saved it. If the relay fails before that, the sender gets an error and most senders try again.

**Repeats.** Delivery is at least once. The server keeps received delivery IDs for 14 days, longer than the relay keeps anything, because a finished job no longer blocks a second one with the same ID. When the _sender_ tries again it gets a new delivery ID, so an integration must also check the sender's own event ID.

**Order.** The relay sends in order of arrival. Handling is not in order: jobs run at the same time and may be retried. An integration that cares must use the sender's time or version, or fetch the current state.

**Limits** (our choice, far below [Cloudflare's](https://developers.cloudflare.com/durable-objects/platform/limits/)):

| Limit                | Value                                                       | Above it                       |
| -------------------- | ----------------------------------------------------------- | ------------------------------ |
| Body                 | 1 MiB                                                       | `413`                          |
| Waiting, per server  | 1,000 webhooks or 50 MiB; one address may fill at most half | `503`, so the sender may retry |
| Kept while away      | 7 days                                                      | deleted                        |
| Addresses per server | 100                                                         | refused to the server          |
| Rate                 | 60 a minute per address, 10,000 a day per server            | `429` with `Retry-After`       |

When something expired, the relay keeps only the count, and the server shows "12 webhooks were lost while this server was off".

**Not possible in the first version:** the server cannot choose the answer to the sender. Services that first send a challenge and expect it back do not work yet. Only `POST` is accepted.

### What the relay can read

- **In transit: everything.** Senders use ordinary HTTPS, so the webhook is readable in the relay's memory until it is encrypted. Encryption at rest does not change that. No relay can avoid it, unless the sender encrypts.
- **At rest: no content.** It can see the server and address IDs, the time and the size.
- **The sender's address** (IP) is visible in transit and not kept.

## 2. Phone notifications

A push message says that something is new, and the phone gets the text from the user's own server, as ntfy does for self-hosted servers.

- The phone registers its push token with the relay through its server, over the server's connection. The relay stores a device ID, the platform and the token, and gives the server the device ID.
- The server sends `notify { device, id, urgency, expires }`. There is **no field for text**, so nobody can add content by accident.
- The relay sends the ID and server ID to Apple (APNs) or Google (FCM). The phone fetches the text and shows it. If it cannot, it shows "Something new in Clanki".
- When Apple or Google says that a token no longer works, the relay deletes it and tells the server.

Apple, Google and the relay still learn that a device got a message, from which server, and when.

**Two consequences.** Away from home the phone can only fetch the text if it can reach the server, so real notifications need Tailscale or job 3. And this needs our own phone app. Until that exists, Web Push may do: the server can send it to an installed web page itself, with encrypted text, without the relay. That is worth trying before we build job 2.

## 3. Remote access

|                         | Managed tunnel, as T3 does                                                                                               | Encrypted stream through the relay                       | Tailscale                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- | ------------------------------------ |
| How                     | each server runs `cloudflared` and gets a public name                                                                    | client and server encrypt with keys exchanged at pairing | the user installs it on both devices |
| **What the relay sees** | the relay service little, but the owner of the Cloudflare account can read and change all traffic                        | which server and device, when, and how many bytes        | nothing                              |
| Works in any browser    | yes                                                                                                                      | no, needs our app                                        | yes, on devices with Tailscale       |
| Effort for the user     | none                                                                                                                     | none                                                     | an account and an app                |
| Cost to us              | [$4.50 a tunnel a month](https://developers.cloudflare.com/tunnel/features/tunnels-for-platforms/) after the first 1,000 | messages and object time                                 | none                                 |

**Recommendation: Tailscale now, the encrypted stream later.** Tailscale is already in step 3 of #163 and needs only documentation. The stream follows when there is a phone app, or when the desktop app can open another server.

- A tunnel ends its encryption at Cloudflare, under our account. We could then read everyone's mail, which is the one thing Clanki promises not to do. At list price it would also cost about $40,500 a month for 10,000 servers.
- The stream needs an app because a web page from `clanki.ai` would load its code from us, and could be changed to steal the keys.
- The stream does put bytes through the relay, although not readable ones. That bends "out of the data path", so it is an [open question](#open-questions).
- The protocol is chosen then, from existing ones such as Noise or TLS with pinned keys. Reserve only this now: every message on the connection has a type, and unknown types are refused without closing it.

## What the relay holds

| Data                                                  | Readable by the relay | Kept                                           |
| ----------------------------------------------------- | --------------------- | ---------------------------------------------- |
| Server ID, public keys, day of last connection        | yes                   | until unlink, or 180 days without a connection |
| Address IDs                                           | yes                   | until revoked or unlinked                      |
| Waiting webhooks                                      | no                    | until acknowledged, at most 7 days             |
| Counts of delivered, refused and expired webhooks     | yes                   | 30 days                                        |
| Later: device ID, platform and push token             | yes                   | until the device or server is removed          |
| Later: account name, sign-in, its servers and devices | yes                   | until the account is deleted                   |

**Deleted is not gone at once.** Cloudflare can restore an object's storage to any moment of the [past 30 days](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/). A deleted webhook therefore exists there, still encrypted, for up to 30 more days. Deleting the server's key makes it unreadable for good.

**Logs** hold the outcome, size, duration and server ID, for at most [7 days](https://developers.cloudflare.com/workers/observability/logs/workers-logs/). Never an address, header, body or IP. Cloudflare's own request logs contain full URLs and are on by default for new Workers, so we turn them off (`invocation_logs: false`). A webhook address is a secret.

### In the EU, with one exception

Every object is created with [`jurisdiction("eu")`](https://developers.cloudflare.com/durable-objects/reference/data-location/), so it runs and stores only in the EU. That does not cover everything:

- The Worker in front of it runs near the sender, anywhere in the world. A webhook from a service in the US is probably decrypted in the US and then sent to the EU. Limiting that too needs [Regional Services](https://developers.cloudflare.com/data-localization/how-to/workers/), which is only for Enterprise.
- Object IDs and logs may be kept outside the EU.
- Cloudflare is an American company. EU storage does not take away American law.

So we say "stored in the EU", and never "does not leave the EU".

### What we tell users

On the page where they connect, in plain words:

> Connect lets other services reach this computer. A message for you passes through our relay, which can read it for a moment while passing it on. If this computer is off, the relay keeps the message encrypted for up to 7 days, in the EU; only this computer can open it. The relay cannot open your Clanki or read your data. You can disconnect at any time.

Before production we also need a privacy page, a contact address for abuse, and Cloudflare's data processing agreement.

## Abuse and safety

| Threat                             | What happens                                                                                                                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guessing an address                | Hopeless: the proof is 128 bits, and a wrong one is refused in the Worker. All refusals look the same                                                                            |
| Flooding a known address           | The limits above. The user replaces the address; other addresses keep working                                                                                                    |
| A leaked address                   | Someone can send false webhooks. The integration must check the sender's signature if there is one, and treats content as untrusted, as it does mail                             |
| Many fake servers                  | Links are limited per IP. Before the proof an object stores nothing, and an unproven connection closes after 10 seconds. A switch stops new links and leaves existing ones alone |
| A hostile server                   | It reaches only its own object. The relay parses every message with Zod, limits its rate, and never connects to an address that a server gives it                                |
| Replaying a proof                  | Useless: the challenge is random and used once                                                                                                                                   |
| Replaying a webhook                | Dropped by its delivery ID. A hostile relay could give it a new one, so integrations also check the sender's event ID                                                            |
| Someone steals the relay's MAC key | They can make proofs, but still have to guess the 128-bit address ID. The key has a version, so it can be replaced while old addresses work                                      |

**The worst a hostile relay can do** is read, change, invent, delay, repeat or drop webhooks from then on, see when a server is online, and send empty notifications. It cannot sign in, read the database, approve a tool or decrypt what was stored before. An automation that a webhook starts still needs approval for the tools that need it. This also describes us, or someone who takes over our Cloudflare account.

Cloudflare's [rate limiter](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) counts per location and approximately. It is the first filter. The object enforces the exact limits.

## On Cloudflare

One Worker checks hostnames, proofs and sizes. One class of Durable Object, `ServerRelay`, has an object per server with its own SQLite storage. It holds the connection, addresses and waiting webhooks.

**No queue.** The object already stores and sends in order. [Queues](https://developers.cloudflare.com/queues/platform/limits/) allow messages of 128 KB, do not keep order per server, and would be a second place with data.

Limits that shape the design:

- **Connections drop.** An object keeps its WebSocket while it [hibernates](https://developers.cloudflare.com/durable-objects/best-practices/websockets/), also through most deployments, but Cloudflare may [close it at any time](https://developers.cloudflare.com/network/websockets/). The server pings every 30 seconds and reconnects.
- **Hibernation starts after [10 seconds](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/) without work** and clears the memory. Whatever must survive is in SQLite or attached to the socket. No timers: they keep the object awake, and an awake object costs money. One alarm handles expiry.
- **Pings do not wake it** and are free if they are WebSocket protocol pings. The server therefore needs a client that can send those, such as `ws`.
- **Sizes:** a message may be [32 MiB, a stored value 8 MB](https://developers.cloudflare.com/durable-objects/platform/limits/). Our 1 MiB fits in one of each.
- **CPU:** 30 seconds per call by default. We need milliseconds.

### Cost

Assumption, per server: always connected, 2 reconnects a day, 50 webhooks a day (1,500 a month), 5 ms of CPU and 0.3 seconds awake for each, and 5% stored at 6 written rows each. Prices are those of [Workers](https://developers.cloudflare.com/workers/platform/pricing/) and [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) on 25 December 2026, in dollars a month without tax:

| Linked servers | Plan | Worker requests | CPU | Object requests | Object time | Rows | Total   | If every webhook were stored |
| -------------- | ---- | --------------- | --- | --------------- | ----------- | ---- | ------- | ---------------------------- |
| 100            | 5    | 0               | 0   | 0               | 0           | 0    | **5**   | 5                            |
| 10,000         | 5    | 2               | 1   | 2               | 13          | 0    | **23**  | 63                           |
| 100,000        | 5    | 44              | 15  | 24              | 75          | 0    | **163** | 1,013                        |

- Storing only when needed is what keeps this cheap: written rows would otherwise be the largest cost.
- Object time is the least certain number. If the average webhook keeps the object awake for 3 seconds instead of 0.3, 100,000 servers cost about $800. Measure it in preview.
- Cloudflare's [spending limit](https://developers.cloudflare.com/workers/platform/spend-management/) does not cover Durable Objects, so we set a billing alert, and our own limits must hold.

## The code

- **`apps/relay`**, because it is something we run, like the other apps. It may import only `contracts`, and nothing may import it. The server and the relay share the message schemas there, and nothing else.
- **Tests** run without a Cloudflare account, in Cloudflare's own runtime on the developer's machine and in CI, with the [Vitest integration](https://developers.cloudflare.com/durable-objects/examples/testing-with-durable-objects/). It can also force hibernation and run alarms. One more test connects a real server to the local relay: send a webhook, stop the server, send another, start it, and see both arrive once.
- **Deploying: Cloudflare's own CLI**, not Alchemy. We have one Worker, one object class, two hostnames and one secret, which fit in one configuration file. T3 uses Alchemy because it also manages databases, queues and tunnels. Cloudflare has recommended [`cf`](https://developers.cloudflare.com/changelog/post/2026-12-08-general-availability/) over wrangler since 8 December 2026, so start with `cf` and use wrangler if something is missing.

| Stage      | Where                                         | Deployed                                  |
| ---------- | --------------------------------------------- | ----------------------------------------- |
| Personal   | on the developer's machine; no account needed | never, or by hand to their own account    |
| Preview    | its own Worker, objects and secrets           | from `main`, automatically                |
| Production | its own Worker, objects and secrets           | by hand from a commit that ran in preview |

Pull requests from others never get the deploy token. There is no preview per pull request, since the local tests run in the same runtime.

**Self-hosting it.** Someone can deploy `apps/relay` to their own Cloudflare account, or write another relay that speaks the protocol in `contracts`. The protocol has a version. The relay supports the previous version for at least six months, because people do not all update on the same day.

## In the server

- **Start and stop.** `startRuntime()` starts the connection after the database and the job runner. `stopRuntime()` stops it before the job runner and the database.
- **Reconnecting.** Wait a random time up to 1 second, doubling to at most 5 minutes, and start over after a minute of being connected. The randomness keeps all servers from returning at once after an outage. Waking from sleep tries at once.
- **When the relay is down,** nothing else notices. Startup does not wait for it, and Settings shows the state. It is not an error to report to Sentry.
- **Settings.** `RELAY_URL` defaults to `https://connect.clanki.ai`. Empty turns the relay off entirely and hides the button. Both go through the config module and `.env.example`. A link belongs to one relay: after changing the address, the user links again.
- **Security.** The connection is not a way into the API. It accepts only known message types, and a webhook can only become a job for the integration that owns the address.

**The settings screen** shows: the state (off, connected, reconnecting, replaced by a copy), the relay's address, "Connect" or "Disconnect", the text above, and per webhook address which integration uses it, when it last received something, and "Replace". And a button that sends a test webhook all the way round.

## First version

1. **The relay:** `packages/contracts` with only the relay's messages, if it does not exist yet; `apps/relay` with linking, addresses, inbox, limits and tests.
2. **The server:** keys, connection, received delivery IDs, the settings screen, `clanki relay link`, and the test webhook.

**Left out:** accounts, notifications, remote access, answers chosen by the server, `GET` webhooks, several relays at once, and a web page for the relay.

**No integration needs it yet.** Mail arrives over IMAP, which has its own way to wait for new mail. The first version is therefore only useful once something receives webhooks, which is the first open question.

### What the owner does, and when

| When                     | What                                                                                                                                                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Now                      | Answer the open questions. `clanki.ai` is already in the Cloudflare account                                                                                                                                             |
| Before the first preview | Choose the Workers Paid plan ($5 a month). The free plan would do for trying it out, but it stops at a daily limit                                                                                                      |
|                          | Create both Workers and attach their four hostnames, once, following a written guide. This needs [Admin for Workers, and Workers Routes for the zone](https://developers.cloudflare.com/workers/authorization/workers/) |
|                          | Make an API token for GitHub that is [Editor of only these two Workers](https://developers.cloudflare.com/changelog/post/2026-09-15-granular-worker-permissions/), and set a billing alert                              |
| Before production        | Approve the privacy text, and choose an address for abuse reports                                                                                                                                                       |
| For notifications        | An Apple Developer membership with an APNs key, and a Firebase project with FCM credentials                                                                                                                             |

The deploy token gets **no rights on the zone**. A token that may change routes of `clanki.ai` could also put a Worker in front of the marketing site. Deployments do not need it as long as the hostnames stay the same.

## Compared with T3 Code

We read T3 Code at commit [`c4ee5b5`](https://github.com/pingdotgg/t3code/tree/c4ee5b53a2c2c0a337cd656c77515d65d018cfd9) (25 December 2026). Its licence is MIT: code may be copied and changed if the copyright and licence notice stay with it. The licence does not give rights to the T3 name or logo. This design copies no code or text. If we ever copy a part, its notice goes with it.

|                     | T3                                                                   | Clanki                                  |
| ------------------- | -------------------------------------------------------------------- | --------------------------------------- |
| Accounts            | Clerk, required                                                      | none at first                           |
| Storage             | Postgres, and objects                                                | one object per server                   |
| Path to the server  | a Cloudflare tunnel each                                             | the server's own WebSocket              |
| Webhooks while away | optional, 24 hours, readable by the relay                            | always, 7 days, encrypted               |
| Notification text   | sent through the relay, Apple and Google                             | fetched from the user's server          |
| Trust               | the relay vouches for new devices, unless the user turns on approval | the server always approves a new device |

What we take over as ideas: the relay stays out of sessions, keys belong to a server and not to an address, a held webhook has a stable ID, and one busy address must not block the others.

## Open questions

1. **What uses the inbox first?** Recommended: an automation trigger "when a webhook arrives", with an address the user can paste into any service. It is small, and useful without a new integration. Otherwise, wait with the relay until an integration needs it.
2. **May encrypted remote traffic pass through the relay later?** Recommended: yes. It cannot read it, and the alternative that avoids it, tunnels, lets our Cloudflare account read everything. Until then: Tailscale.
3. **Is it fine to start without accounts?** Recommended: yes. Nothing in the first version needs one, and an account can be added to a linked server later.
4. **How long should webhooks wait for a server that is off?** Recommended: 7 days, enough for a holiday week. Longer means more data with us, shorter loses more.
5. **Is "stored in the EU, but may be processed elsewhere for a moment" good enough?** Recommended: yes, if we say so plainly. More needs an Enterprise contract.

## Could not confirm

Check these while building:

- After how long Cloudflare closes an idle WebSocket, and whether a connection has a maximum age. The documentation gives no number.
- Whether deleting all storage of an object also deletes its 30 days of history. We assume it does not.
- Whether the Vitest integration works with Vitest 5, which our Vite+ uses. The documentation asks for `^4.1.0`. Otherwise `apps/relay` gets its own Vitest 4.
- Whether `cf` 1.0 covers all we need: two stages, the EU objects, and the rate limiter.
- How long an object really stays awake per webhook, which decides most of the cost.
- Whether Enterprise prices for tunnels are lower than the list price.
