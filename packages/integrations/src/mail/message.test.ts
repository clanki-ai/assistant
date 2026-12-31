import { expect, it } from "vite-plus/test";

import { chooseTextParts, sourceToEmailRow, toEmailRow } from "./message.ts";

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

const readSource = (type: string, body: string) =>
  sourceToEmailRow({
    uid: 1,
    id: "1",
    receivedAt: new Date(0),
    source: Buffer.from(`Content-Type: ${type}; charset=utf-8\r\n\r\n${body}`),
  });
const previewOf = async (html: string) => (await readSource("text/html", html)).snippet;

it("shows names of characters as those characters in the preview", async () => {
  const html = "<p>Your parcel&zwnj;&nbsp;&zwnj; is here &ndash; it&rsquo;s &euro;5</p>";
  expect(await previewOf(html)).toBe("Your parcel is here \u2013 it\u2019s \u20AC5");
});

it("keeps the text after a < that starts no tag in the preview", async () => {
  const html = "<p>Room for < 10 people. Reply today</p><p>Bye</p>";
  expect(await previewOf(html)).toBe("Room for < 10 people. Reply today Bye");
});

const HTML = '<div hidden>secret</div><a href="https://post.example/1">Track</a>';
const TEXT = "Track (https://post.example/1)";

const part = (type: "text/plain" | "text/html", content: string) => ({
  chosen: { path: "1", type, part: { type } },
  content: Buffer.from(content),
});

it("makes the text of a mail with only HTML, in both ways to read one", async () => {
  expect(await readSource("text/html", HTML)).toMatchObject({ body_text: TEXT });
  expect(await readSource("text/plain", "Hello\n")).toMatchObject({ body_text: "Hello\n" });
  const parts = `--b\r\nContent-Type: text/plain\r\n\r\nHello\r\n--b\r\nContent-Type: text/html\r\n\r\n${HTML}\r\n--b--`;
  expect((await readSource("multipart/alternative; boundary=b", parts)).body_text).toMatch(
    /^Hello\s*$/,
  );

  const readParts = async (plain: string | null) => {
    const { body_text: text } = await toEmailRow(
      { header: Buffer.from("Subject: Parcel"), receivedAt: new Date(0) },
      [part("text/html", HTML), ...(plain === null ? [] : [part("text/plain", plain)])],
    );
    return text;
  };
  expect(await readParts(null)).toBe(TEXT);
  expect(await readParts("\r\n \r\n")).toBe(TEXT);
  expect(await readParts("Hello")).toMatch(/^Hello\s*$/);
});
