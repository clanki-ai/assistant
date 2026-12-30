import { expect, it } from "vite-plus/test";

import { readContact } from "./vcard.ts";

const toCard = (...lines: string[]) =>
  ["BEGIN:VCARD", "VERSION:3.0", ...lines, "END:VCARD"].join("\r\n");

it("reads a contact as Apple writes it", () => {
  const card = toCard(
    "N:Lovelace;Ada;;;",
    "FN:Ada Lovelace",
    String.raw`ORG:Engines\; Ltd;Research;`,
    "TITLE:Analyst",
    "EMAIL;type=INTERNET;type=HOME;type=pref:Ada@Example.com",
    "item1.EMAIL;type=INTERNET:work@example.com",
    "item1.X-ABLabel:_$!<Other>!$_",
    "TEL;type=CELL;type=VOICE:+31 6 1234 5678",
    String.raw`item2.ADR;type=HOME;x="a:b":;;Main Street 1\nFloor 2;Utrecht;;3511 AB;Netherlands`,
    "BDAY;value=date:1990-12-10",
    String.raw`NOTE:Likes tea\, and\nvery long n`,
    " umbers",
  );
  expect(readContact(card)).toStrictEqual({
    name: "Ada Lovelace",
    company: "Engines; Ltd, Research",
    job_title: "Analyst",
    emails: "ada@example.com\nwork@example.com",
    phones: "+31 6 1234 5678",
    addresses: "Main Street 1, Floor 2, Utrecht, 3511 AB, Netherlands",
    birthday: "1990-12-10",
    notes: "Likes tea, and\nvery long numbers",
  });
});

it.each([
  ["BDAY;X-APPLE-OMIT-YEAR=1604;value=date:1604-02-29", "1604-02-29"],
  ["BDAY:--0410", "1604-04-10"],
  ["BDAY:19900410T000000Z", "1990-04-10"],
  ["BDAY:in spring", null],
])("reads the birthday of %s", (line, birthday) => {
  expect(readContact(toCard("FN:Ada", line))?.birthday).toBe(birthday);
});

it("names a contact without a name after its company or address", () => {
  expect(readContact(toCard("FN:", "ORG:Bakery"))?.name).toBe("Bakery");
  expect(readContact(toCard("EMAIL:shop@example.com"))?.name).toBe("shop@example.com");
});

it("leaves out groups of contacts", () => {
  expect(readContact(toCard("FN:Family", "X-ADDRESSBOOKSERVER-KIND:group"))).toBeNull();
});
