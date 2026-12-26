export type MailProblem = {
  /** When the service refused the key, only the user can fix it. */
  code:
    | "mail_key_refused"
    /** The key may be right, but the account does not let us in. */
    | "mail_not_allowed"
    | "mail_setup_incomplete"
    /** The service wants us to stop for a while. */
    | "mail_limit_reached"
    | "mail_not_secure"
    | "mail_unreachable"
    /** One message that cannot be read. The connection may have ended because of it. */
    | "mail_message_unreadable";
  message: string;
};

/** What differs per mail service. Knows no secrets, so the browser may use it too. */
export type MailProvider = {
  name: string;
  /** Always over TLS from the first byte, with the certificate checked. */
  host: string;
  port: number;
  /** Where the user makes a key for Clanki, and removes it again. */
  keyUrl: string;
  /** Clanki stops for the day here, well before the service does. Other mail programs count too. */
  maxBytesPerDay: number;
  /** Returns the key as the service expects it, or null when the text cannot be one. */
  parseKey: (text: string) => string | null;
  /** The same for every way to write the address of one mailbox. Only for comparing. */
  getMailboxName: (address: string) => string;
  /** Turns what the server says into words for the user, when it is about the account. */
  explainAnswer: (answer: string, refusedKey: boolean) => MailProblem | null;
};

export const gmail: MailProvider = {
  name: "Gmail",
  host: "imap.gmail.com",
  port: 993,
  keyUrl: "https://myaccount.google.com/apppasswords",
  // Google allows 2,500 MB.
  maxBytesPerDay: 1_000 * 1024 * 1024,
  parseKey: (text) => {
    // Google shows it in four groups, with spaces that may be non-breaking.
    const key = text.replaceAll(/\s/g, "");
    return /^[a-z]{16}$/i.test(key) ? key.toLowerCase() : null;
  },
  getMailboxName: (address) => {
    const [, name = "", domain = ""] = /^(.*)@(.*)$/.exec(address.toLowerCase()) ?? [];
    // Not for the domain of a company or school, where a dot can make it somebody else.
    return domain === "gmail.com" || domain === "googlemail.com"
      ? `${name.replace(/\+.*/, "").replaceAll(".", "")}@gmail.com`
      : address.toLowerCase();
  },
  explainAnswer: (answer, refusedKey) => {
    // Google also answers these to a correct key.
    if (/too many simultaneous connections/i.test(answer)) {
      return {
        code: "mail_limit_reached",
        message:
          "Too many programs read this mailbox at the same time. Clanki tries again later by itself.",
      };
    }
    if (/OVERQUOTA|bandwidth limits/i.test(answer)) {
      return {
        code: "mail_limit_reached",
        message:
          "Google paused access to this mailbox because a lot of mail was read. Clanki continues later by itself.",
      };
    }
    if (!refusedKey) {
      return null;
    }
    if (/application-specific password/i.test(answer)) {
      return {
        code: "mail_key_refused",
        message:
          "That is the normal password of your Google account. Clanki needs an app password, which you make on Google's page.",
      };
    }
    if (/not enabled for IMAP|domain administrator|disabled/i.test(answer)) {
      return {
        code: "mail_not_allowed",
        message:
          "This account does not let other apps read its mail. For a work or school account, ask the administrator to allow IMAP and app passwords. Accounts with Advanced Protection cannot use Clanki.",
      };
    }
    if (/WEBALERT|web login required|via your web browser/i.test(answer)) {
      return {
        code: "mail_not_allowed",
        message:
          "Google wants to check that this is you. Open Gmail in your browser, sign in, and try again.",
      };
    }
    if (/AUTHENTICATIONFAILED|invalid credentials/i.test(answer)) {
      return {
        code: "mail_key_refused",
        message:
          "Google did not accept this app password for this address. Check both, or make a new app password. Google removes app passwords when you change your password or turn off 2-Step Verification.",
      };
    }
    return null;
  },
};
