import { expect, it } from "vite-plus/test";

import { chooseTextParts, sourceToEmailRow } from "./message.ts";

it("does not take the text of an attached email for that of the message", () => {
  const text = { part: "1", type: "text/plain", size: 12 };
  const attached = {
    part: "2",
    type: "message/rfc822",
    childNodes: [{ part: "2.1", type: "text/plain", size: 900 }],
  };

  expect(chooseTextParts({ type: "multipart/mixed", childNodes: [text, attached] })).toStrictEqual([
    { path: "1", type: "text/plain", part: text },
  ]);
});

const previewOf = async (html: string) => {
  const source = Buffer.from(`Content-Type: text/html; charset=utf-8\r\n\r\n${html}`);
  return (await sourceToEmailRow({ uid: 1, id: "1", receivedAt: new Date(0), source })).snippet;
};

it("shows names of characters as those characters in the preview", async () => {
  const html = "<p>Your parcel&zwnj;&nbsp;&zwnj; is here &ndash; it&rsquo;s &euro;5</p>";
  expect(await previewOf(html)).toBe("Your parcel is here \u2013 it\u2019s \u20AC5");
});

it("keeps the text after a < that starts no tag in the preview", async () => {
  const html = "<p>Room for < 10 people. Reply today</p><p>Bye</p>";
  expect(await previewOf(html)).toBe("Room for < 10 people. Reply today Bye");
});
