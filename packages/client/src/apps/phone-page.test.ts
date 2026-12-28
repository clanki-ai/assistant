import { expect, it } from "vite-plus/test";

import { composePhonePage } from "./phone-page.ts";

it("keeps the page of an app inside its sandbox on the phone, whatever it holds", () => {
  const source = `<p title="&quot;">"></iframe><script>alert(1)</script>`;
  const [, attribute = ""] =
    /<iframe sandbox="allow-scripts" srcdoc="([^"]*)"><\/iframe>\n<script>/.exec(
      composePhonePage(source),
    ) ?? [];
  expect(attribute.replaceAll("&quot;", '"').replaceAll("&amp;", "&")).toContain(source);
});
