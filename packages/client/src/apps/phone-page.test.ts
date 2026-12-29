import { afterEach, expect, it, vi } from "vite-plus/test";

import { composePhonePage } from "./phone-page.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps the page of an app inside its sandbox on the phone, whatever it holds", () => {
  const source = `<p title="&quot;">"></iframe><script>alert(1)</script>`;
  const [, attribute = ""] =
    /<iframe sandbox="allow-scripts" srcdoc="([^"]*)"><\/iframe>\n<script>/.exec(
      composePhonePage(source, "key"),
    ) ?? [];
  expect(attribute.replaceAll("&quot;", '"').replaceAll("&amp;", "&")).toContain(source);
});

it("passes on only what is for or from the app that it shows", async () => {
  const [, relay = ""] = /<script>([^<]*)<\/script>$/.exec(composePhonePage("", "mine:")) ?? [];
  const page = new EventTarget();
  const app = { postMessage: vi.fn<(message: string, origin: string) => void>() };
  const phone = { postMessage: vi.fn<(message: string) => void>() };
  vi.stubGlobal("window", { ReactNativeWebView: phone });
  vi.stubGlobal("document", { querySelector: () => ({ contentWindow: app }) });
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  await import(`data:text/javascript,${encodeURIComponent(relay)}`);
  const send = (source: unknown, data: string) =>
    page.dispatchEvent(Object.assign(new Event("message"), { source, data }));

  send(app, "question");
  send(null, "other:secret");
  send(null, "mine:answer");
  expect(phone.postMessage.mock.calls).toStrictEqual([["mine:question"]]);
  expect(app.postMessage.mock.calls).toStrictEqual([["answer", "*"]]);
});
