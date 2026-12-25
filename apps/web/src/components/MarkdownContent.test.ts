import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vite-plus/test";

import { MarkdownContent } from "./MarkdownContent.tsx";

const render = (content: string) =>
  renderToStaticMarkup(createElement(MarkdownContent, { content, variant: "assistant" }));

it.each([
  "![r](https://tracker.invalid/pixel.png?q=1)",
  "![r](//tracker.invalid/pixel.png?q=1)",
  String.raw`![r](/\tracker.invalid/pixel.png?q=1)`,
  "![r][x]\n\n[x]: https://tracker.invalid/pixel.png?q=1",
  "[![r](https://tracker.invalid/pixel.png?q=1)](https://example.com)",
  "![r](/api/auth/callback?to=https://tracker.invalid/)",
  '<img src="https://tracker.invalid/pixel.png?q=1">',
])("does not load the image in %s", (content) => {
  const html = render(content);

  expect(html).not.toContain("<img");
  expect(html).toContain("tracker.invalid");
});

it("shows a remote image as a link, which only goes to a web page", () => {
  expect(render("![Cat](https://example.com/cat.png)")).toContain(
    '<a href="https://example.com/cat.png" target="_blank" rel="noopener noreferrer">Cat (https://example.com/cat.png)</a>',
  );
  expect(render("![Cat](javascript:alert)")).toContain('href=""');
});

it.each(["data:image/png;base64,AAAA", "/api/chats/chat-1/images/image-1"])(
  "shows the local image %s",
  (src) => {
    expect(render(`![Cat](${src})`)).toContain(`<img src="${src}" alt="Cat"/>`);
  },
);
