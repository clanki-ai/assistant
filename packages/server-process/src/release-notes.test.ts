import { expect, it } from "vite-plus/test";

import { readReleaseNotes } from "./release-notes.ts";

it("keeps the text of the notes, with their paragraphs and lists", () => {
  const html = `<h2>New</h2>
<p>The app shows <code>notes</code> &amp; more.</p>
<ul>
<li>One</li>
<li>Two&#39;s <a href="https://example.com">link</a></li>
</ul>`;
  expect(readReleaseNotes(html)).toBe("New\n\nThe app shows notes & more.\n\n• One\n• Two's link");
});

it("keeps what is bold", () => {
  const html = "<ul>\n<li><strong>Updates</strong> are<br>faster</li>\n</ul>";
  expect(readReleaseNotes(html)).toBe("• **Updates** are\nfaster");
});

it("shows what looks like HTML in the notes as text, not as HTML", () => {
  expect(readReleaseNotes("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>")).toBe(
    "<script>alert(1)</script>",
  );
});

it("has no notes for a release without text", () => {
  expect(readReleaseNotes("<p> </p>\n")).toBeNull();
});
