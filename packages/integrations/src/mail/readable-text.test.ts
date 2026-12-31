import { expect, it } from "vite-plus/test";

import { readHtml } from "./readable-text.ts";

const TRACK = "https://post.example/track?code=3SABC&zip=1234AB";
const button = `<a href="${TRACK.replace("&", "&amp;")}">Track your parcel</a>`;

it("reads tables for layout, with a line for each row and the address of a button", () => {
  const html = `<html><head><title>Post</title></head><body><table><tr><td align="center"><table>
    <tr><td><h1>Your parcel</h1><p>It comes on\n   <b>Friday</b>.</p></td></tr>
    <tr><td><table><tr><td>From</td><td>Book shop</td></tr><tr><td>Code</td><td>3SABC</td></tr></table></td></tr>
    <tr><td>&nbsp;</td></tr><tr><td bgcolor="#000">${button}</td></tr>
  </table></td></tr></table></body></html>`;
  const text = readHtml(html);
  expect(text.split(/\n+/)).toStrictEqual([
    "Your parcel",
    "It comes on Friday.",
    "From Book shop",
    "Code 3SABC",
    `Track your parcel (${TRACK})`,
  ]);
  expect(text).not.toContain("\n\n\n");
});

it.each([
  `<div style="color:#fff;DISPLAY: none !important">secret</div>`,
  `<span style="visibility:hidden">secret</span>`,
  `<p hidden>secret</p>`,
  `<div style="max-height:0px;overflow:hidden">secret</div>`,
  `<div style="font-size:1px;line-height:1px"><i>secret</i></div>`,
  `<div style="display:none">${button}</div>`,
  `<style>.secret { color: red }</style><script>secret("</p>")</script>`,
  `<!--[if mso]><table><tr><td>secret</td></tr></table><![endif]-->`,
  `<img src="https://post.example/open.gif" width="1" height="1" alt="secret">`,
])("leaves out what a reader does not see: %s", (hidden) => {
  expect(readHtml(`<body>${hidden}<p>Hello</p></body>`)).toBe("Hello");
});

it("gives the address of a link around an image, and once when it is the text", () => {
  const image = '<img src="https://post.example/i.png"';
  expect(readHtml(`<a href="${TRACK}">${image} alt="Track"></a>`)).toBe(`Track (${TRACK})`);
  expect(readHtml(`<a href="${TRACK}">${image}></a>`)).toBe(TRACK);
  expect(readHtml(`<a href="${TRACK}">${TRACK}</a>`)).toBe(TRACK);
});

it("reads entities, and drops characters that only fill up space", () => {
  const filler = "&#847;&zwnj;&nbsp;&#8199;&shy;".repeat(50);
  expect(readHtml(`Caf&eacute;&nbsp;&euro;5 &lt;b&gt;${filler}<br><br><br><br>ok`)).toBe(
    "Café €5 <b>\n\nok",
  );
});

it("reads HTML that closes nothing, and gives nothing when there is no text", () => {
  const text = readHtml(`<body><table><tr><td>Hello<tr><td><a href="${TRACK}">Track`);
  expect(text).toContain("Hello");
  expect(text).toContain(`Track (${TRACK})`);
  expect(readHtml('<body><img src="https://post.example/a.png"> &nbsp;</body>')).toBe("");
});

// Without the limits, these take minutes or fail.
it.each(["<div>", "<p>x", button])("reads two megabytes of %s", (part) => {
  expect(readHtml(`Hello ${part.repeat((2 * 1024 * 1024) / part.length)}`)).toMatch(/^Hello/);
});

it("brings the link of a long mail into what an AI step reads", () => {
  const css = ".column { padding: 0 12px; font-family: Arial, sans-serif } ".repeat(200);
  const cell = `<tr><td style="padding:0 24px;font-family:Arial,sans-serif;font-size:14px;line-height:20px"><!--[if mso]><v:rect fill="true"></v:rect><![endif]-->`;
  const lines = Array.from({ length: 30 }, (_, index) => `${cell}Line ${index}</td></tr>`).join("");
  const html = `<html><head><style>${css}</style></head><body><table>${cell}Your parcel comes on Friday</td></tr>${lines}${cell}${button}</td></tr>${lines.repeat(3)}</table></body></html>`;
  expect(html.length).toBeGreaterThan(30_000);
  expect(html.indexOf("Your parcel")).toBeGreaterThan(12_000);
  expect(html.indexOf("<a href")).toBeGreaterThan(17_000);

  const text = readHtml(html).slice(0, 8_000);
  expect(text.startsWith("Your parcel comes on Friday")).toBe(true);
  expect(text).toContain(`Track your parcel (${TRACK})`);
});
