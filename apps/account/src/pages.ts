import type { User } from "./auth.ts";

/** Text that is safe to put in a page. */
type Html = { readonly html: string };
type Value = Html | string | null | readonly Html[];

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function render(value: Value): string {
  if (value === null) {
    return "";
  }
  if (typeof value === "string") {
    return value.replaceAll(/[&<>"']/g, (character) => ESCAPES[character] ?? "");
  }
  return "html" in value ? value.html : value.map(({ html: part }) => part).join("");
}

/** Escapes every value that is not made with it. */
const html = (texts: TemplateStringsArray, ...values: Value[]): Html => ({
  html: String.raw({ raw: texts }, ...values.map((value) => render(value))),
});

/** The colors and shapes of the web app. */
export const STYLES = `:root {
  color-scheme: light dark;
  --page: light-dark(oklch(0.987 0.002 197.1), oklch(0.148 0.004 228.8));
  --card: light-dark(oklch(1 0 0), oklch(0.218 0.008 223.9));
  --text: light-dark(oklch(0.148 0.004 228.8), oklch(0.987 0.002 197.1));
  --muted: light-dark(oklch(0.56 0.021 213.5), oklch(0.723 0.014 214.4));
  --border: light-dark(oklch(0.925 0.005 214.3), oklch(1 0 0 / 10%));
  --primary: light-dark(oklch(0.555 0.163 48.998), oklch(0.473 0.137 46.201));
  --error: light-dark(oklch(0.577 0.245 27.325), oklch(0.704 0.191 22.216));
}
* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100dvh;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: var(--page);
  color: var(--text);
  font: 0.875rem/1.5 "Nunito Sans", system-ui, sans-serif;
}
main {
  width: 100%;
  max-width: 24rem;
  padding: 2rem;
  border: 1px solid var(--border);
  border-radius: 1.25rem;
  background: var(--card);
}
header { text-align: center; margin-bottom: 1.5rem; }
header p { margin: 0; font-size: 1.5rem; font-weight: 600; letter-spacing: -0.025em; }
h1 { margin: 0; font-size: 0.875rem; font-weight: 400; color: var(--muted); }
h2 { margin: 1.5rem 0 0.25rem; font-size: 1rem; font-weight: 500; }
p { margin: 0 0 1rem; overflow-wrap: anywhere; }
form { margin: 0 0 0.5rem; }
button, .button {
  display: block;
  width: 100%;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--border);
  border-radius: 1rem;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 500;
  text-align: center;
  text-decoration: none;
  cursor: pointer;
}
button.primary { border-color: transparent; background: var(--primary); color: oklch(0.987 0.022 95.277); }
button.danger, .button.danger, [role="alert"] { color: var(--error); }
:is(button, .button):focus-visible { outline: 3px solid var(--muted); outline-offset: 2px; }
[role="alert"], [role="status"] {
  padding: 0.75rem 1rem;
  border: 1px solid var(--border);
  border-radius: 1rem;
}
.muted { margin: 1rem 0 0; color: var(--muted); }
.code { font: 600 1.75rem/1.2 ui-monospace, monospace; letter-spacing: 0.1em; text-align: center; }
`;

const SECURITY_HEADERS = {
  "cache-control": "no-store",
  // A form may lead to the sign-in pages, because browsers also check where its answer redirects to.
  "content-security-policy":
    "default-src 'none'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://accounts.google.com https://appleid.apple.com",
  // The address of a request is only for the person who opens it.
  "referrer-policy": "same-origin",
  "x-content-type-options": "nosniff",
};

function page(title: string, content: Html, status = 200) {
  const { html: text } = html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${title} · Clanki</title>
        <link rel="stylesheet" href="/styles.css" />
      </head>
      <body>
        <main>
          <header>
            <p>Clanki</p>
            <h1>${title}</h1>
          </header>
          ${content}
        </main>
      </body>
    </html>`;
  return new Response(text, {
    status,
    headers: { ...SECURITY_HEADERS, "content-type": "text/html; charset=utf-8" },
  });
}

const formatDay = (time: number) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" }).format(time);

export function signInPage(
  methods: ReadonlyArray<{ id: string; label: string }>,
  next: string,
  hasFailed: boolean,
) {
  return page(
    next === "/" ? "Sign in to your account" : "Sign in to connect this computer",
    html`${hasFailed ? html`<p role="alert">You are not signed in. Try again.</p>` : null}
      ${methods.map(
        ({ id, label }) =>
          html`<form method="post" action="/sign-in/${id}">
            <input type="hidden" name="next" value="${next}" />
            <button type="submit">${label}</button>
          </form>`,
      )}
      ${methods.length === 0 ? html`<p role="alert">Signing in is not possible yet.</p>` : null}
      <p class="muted">
        The account lets your devices reach your computer with Connect. It keeps your email address
        and which computer is connected. Your data stays on your computer, and Connect cannot read
        it.
      </p>`,
  );
}

export function confirmPage(
  user: User,
  { id, code }: { id: string; code: string },
  replaced: { server_id: string; connected_at: number } | null,
) {
  return page(
    "Connect this computer to your account",
    html`<p>Clanki on your computer shows a code. Continue only if it is this one:</p>
      <p class="code">${code}</p>
      ${
        replaced
          ? html`<p role="alert">
              Your account has a computer already, connected on ${formatDay(replaced.connected_at)}.
              This one replaces it, and your devices then no longer reach the other one with
              Connect.
            </p>`
          : null
      }
      <form method="post" action="/connect/${id}">
        <input type="hidden" name="replaces" value="${replaced?.server_id ?? ""}" />
        <button type="submit" class="primary">
          ${replaced ? "Replace the other computer" : "Connect this computer"}
        </button>
      </form>
      <a class="button" href="/">Cancel</a>
      <p class="muted">Signed in as ${user.email}</p>`,
  );
}

export const expiredPage = () =>
  page(
    "This request has expired",
    html`<p>Sign in again from Clanki on your computer. It then shows a new code.</p>`,
    404,
  );

export function accountPage(
  user: User,
  server: { connected_at: number } | null,
  hasConnected: boolean,
) {
  return page(
    "Your account",
    html`${
        hasConnected
          ? html`<p role="status">
              The computer is connected. You can close this page and go back to Clanki.
            </p>`
          : null
      }
      <h2>Email address</h2>
      <p>${user.email}</p>
      <h2>Computer</h2>
      ${
        server
          ? html`<p>Connected on ${formatDay(server.connected_at)}</p>
              <form method="post" action="/disconnect">
                <button type="submit">Disconnect the computer</button>
              </form>`
          : html`<p>
              No computer is connected. Turn on Connect in Settings of Clanki, and sign in there.
            </p>`
      }
      <h2>Account</h2>
      <form method="post" action="/sign-out"><button type="submit">Sign out</button></form>
      <a class="button danger" href="/delete">Delete account…</a>`,
  );
}

export const deletePage = (user: User) =>
  page(
    "Delete your account?",
    html`<p>
        This deletes ${user.email} and everything else we keep about you. Your devices then no
        longer reach your computer with Connect. The data in Clanki stays on your computer.
      </p>
      <form method="post" action="/delete">
        <button type="submit" class="danger">Delete account</button>
      </form>
      <a class="button" href="/">Cancel</a>`,
  );
