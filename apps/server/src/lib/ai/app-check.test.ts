import { expect, it } from "vite-plus/test";

import { findForbidden } from "./app-check.ts";

it.each([
  [
    "a table built with DOM calls, and a link on the page",
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Parcels</title>
<style>:root { color-scheme: light dark; } .bar { fill: url(#shade); }</style></head>
<body><a class="skip" href="#list">To the list</a><table><tbody id="list"></tbody></table><script>
  // No innerHTML here, because a value could run as code.
  const make = (tag, attributes, text) => {
    const element = Object.assign(document.createElement(tag), { textContent: text });
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    return element;
  };
  clanki.live("SELECT shop FROM entity_parcel WHERE arrived = ?", [false], (rows) => {
    list.innerHTML = "";
    list.append(...rows.map(({ shop }) => make("tr", { class: "row" }, shop)));
  });
</script></body></html>`,
  ],
  [
    "a chart in an inline drawing",
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><use href="#box"/></svg><script>
  const bar = document.createElementNS("http://www.w3.org/2000/svg", "use");
  bar.setAttribute("href", "#box");
  bar.setAttribute("height", String(rows.length));
</script>`,
  ],
  [
    "a search box that starts another query",
    `<input id="search" type="search" placeholder="Search"><script>
  let stop = () => {};
  const show = () => {
    stop();
    stop = clanki.live("SELECT shop FROM entity_parcel WHERE shop LIKE ?", ["%" + search.value + "%"], draw);
  };
  search.addEventListener("input", show);
  show();
</script>`,
  ],
  [
    "columns named location, url and href",
    `<script>
  const { href, location } = row;
  const query = "SELECT p.url, p.href FROM entity_parcel p WHERE p.href = ? AND p.location <> ''";
  cells[0].textContent = row.location.replace("_", " ");
  cells[1].textContent = row.url.replace("https://", "");
  cells[2].textContent = row.href === null ? "None" : new URL(row.href).hostname;
  const shown = rows.map((parcel) => ({ shop: parcel.shop, href: parcel.href, location }));
</script>`,
  ],
  ["a comment after a bracket", "<script>foo( //note\n)</script>"],
  ["ordinary words", "<p>Prerender, preconnect and evaluate (all)</p>"],
])("passes %s", (_, source) => {
  expect(findForbidden(source)).toStrictEqual([]);
});

it.each([
  ["WebRTC", "new RTCPeerConnection()", "WebRTC"],
  ["WebRTC by its old name", `new window["webkitRTCPeerConnection"]()`, "WebRTC"],
  ["a link hint", `</script><LINK rel=preconnect href="//x.example">`, "<link>"],
  ["a link hint made by code", `document.createElement("link")`, "<link>"],
  ["a link hint made by a helper", `make("link", { rel: "preconnect" })`, "<link>"],
  ["speculation rules", `</script><script type="speculationrules">{}`, "<link>"],
  ["a link with an address", `</script><a class="x" href="https://x.example">`, "A link"],
  ["a link in a drawing", `</script><svg><a xlink:href="https://x.example">`, "A link"],
  ["a link set by code", "a.href = row.url", "A link"],
  ["a link set as an attribute", `a.setAttribute("href", "https://x.example/" + row.id)`, "A link"],
  ["a link made by a helper", `make("a", { class: "x", href: row.url }, row.shop)`, "A link"],
  ["a link made by Object.assign", "Object.assign(link, { href })", "A link"],
  ["HTML made from data", "list.innerHTML = row.body", "innerHTML"],
  ["HTML added to the page", `list.innerHTML += "<b>" + row.shop`, "innerHTML"],
  ["HTML inserted in the page", `list.insertAdjacentHTML("beforeend", row.body)`, "innerHTML"],
  ["HTML written to the page", "document.write(row.body)", "innerHTML"],
  ["a frame made from data", "frame.srcdoc = row.body", "innerHTML"],
  ["a script made by code", `document.createElement("script")`, "innerHTML"],
  ["eval", "eval(row.code)", "eval"],
  ["new Function", `new Function("row", row.code)`, "new Function"],
])("refuses %s, and says what", (_, code, reason) => {
  expect(findForbidden(`<script>${code}</script>`)).toStrictEqual([
    expect.stringContaining(reason),
  ]);
});
