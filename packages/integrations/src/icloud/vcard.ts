import { isDay } from "@clanki/contracts/dates";

export type ContactRow = {
  name: string | null;
  company: string | null;
  job_title: string | null;
  emails: string | null;
  phones: string | null;
  addresses: string | null;
  birthday: string | null;
  notes: string | null;
};

type Property = { name: string; value: string };

/** What Apple writes for a birthday without a year. */
const NO_YEAR = "1604";

/** The name can have a group before it, and parameters after it whose text can hold a colon. */
const LINE = /^(?:[\w-]+\.)?([\w-]+)((?:;(?:"[^"]*"|[^":])*)?):(.*)$/s;

function readProperties(text: string): Property[] {
  // A long line goes on after a line break and a space.
  const lines = text.replaceAll(/\r?\n[ \t]/g, "").split(/\r?\n/);
  return lines.flatMap((line) => {
    const [, name, , value] = LINE.exec(line) ?? [];
    return name === undefined || value === undefined ? [] : [{ name: name.toUpperCase(), value }];
  });
}

const unescape = (text: string) =>
  text.replaceAll(/\\(.)/gs, (_, character: string) =>
    character.toLowerCase() === "n" ? "\n" : character,
  );

/** The parts of a name, company or address, without the empty ones. */
const readParts = (value: string) =>
  Array.from(value.matchAll(/(?:^|;)((?:\\.|[^\\;])*)/gs), ([, part = ""]) =>
    unescape(part).trim(),
  ).filter((part) => part !== "");

const toLines = (values: string[]) =>
  [...new Set(values.filter((value) => value !== ""))].join("\n") || null;

function readBirthday(value: string): string | null {
  const [, year = NO_YEAR, month, day] =
    /^(?:(\d{4})-?|--)(\d{2})-?(\d{2})(?:T|$)/.exec(value.trim()) ?? [];
  const birthday = `${year}-${month}-${day}`;
  return isDay(birthday) ? birthday : null;
}

/** Null for a group of contacts, which is stored as a contact too. */
export function readContact(text: string): ContactRow | null {
  const properties = readProperties(text);
  const list = (name: string) =>
    properties.flatMap((property) => (property.name === name ? [property.value] : []));
  const isGroup = ["KIND", "X-ADDRESSBOOKSERVER-KIND"].some((name) =>
    list(name).some((value) => value.trim().toLowerCase() === "group"),
  );
  if (isGroup) {
    return null;
  }

  const first = (name: string) => list(name).at(0) ?? "";
  const readText = (name: string) => unescape(first(name)).trim() || null;

  const company = readParts(first("ORG")).join(", ") || null;
  const emails = toLines(list("EMAIL").map((value) => unescape(value).trim().toLowerCase()));
  const phones = toLines(list("TEL").map((value) => unescape(value).trim().replace(/^tel:/i, "")));
  return {
    name: readText("FN") ?? company ?? emails?.split("\n")[0] ?? phones?.split("\n")[0] ?? null,
    company,
    job_title: readText("TITLE"),
    emails,
    phones,
    addresses: toLines(
      list("ADR").map((value) =>
        readParts(value)
          .join(", ")
          .replaceAll(/\s*\n\s*/g, ", "),
      ),
    ),
    birthday: readBirthday(first("BDAY")),
    notes: readText("NOTE"),
  };
}
