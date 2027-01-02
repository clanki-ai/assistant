import { createScriptedProvider } from "@clanki/providers/testing";
import type { Target } from "@clanki/contracts/chats/browse";
import { setUpTestDatabase } from "@clanki/db/testing";
import type { Browsers } from "@clanki/vm/browser";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { runEffect, stopServices } from "#/lib/services.ts";
import { useWebsite } from "#/lib/use-website.ts";
import { setUpTestHome } from "#/test/home.ts";

const actions: string[] = [];
let address = "";
/** Where the link leads, and where a click leads. */
let landing = "";
let next = "";
let text = "";

const look = Effect.sync(() => ({ address, title: "Track", text, isCutOff: false }));
const inspect = (key: string, element: number): Target => ({
  browser: key,
  element,
  address,
  host: new URL(address).host,
  role: "textbox",
  label: "Code",
  nearby: [],
});
/** Whether a click or a key does anything. */
let hasChanged = true;
const act = (action: string) =>
  Effect.suspend(() => {
    actions.push(action);
    return Effect.map(look, (page) => ({ ...page, hasChanged }));
  });
const browsers: Browsers["Service"] = {
  open: (key) => {
    address = landing;
    return act(`open ${key}`);
  },
  look: () => look,
  inspect: (key, element) => Effect.sync(() => inspect(key, element)),
  click: (_key, target) => {
    address = next;
    return act(`click ${target.element}`);
  },
  fill: (_key, fields) =>
    act(`fill ${fields.map(({ target, value }) => `${target.element}=${value}`).join(" ")}`),
  press: (_key, target, name) => act(`press ${name} in ${target.element}`),
  close: (key) => Effect.sync(() => actions.push(`close ${key}`)),
};

vi.mock(import("@clanki/vm/browser"), async (importOriginal) => {
  const original = await importOriginal();
  vi.spyOn(original.Browsers, "layer").mockImplementation(() =>
    Layer.sync(original.Browsers, () => browsers),
  );
  return original;
});

const generate = vi.fn<(options: { prompt: string }) => Promise<unknown>>();
vi.mock(import("@clanki/providers"), async (importOriginal) => {
  const provider = createScriptedProvider({ generate: (options) => generate(options) });
  return { ...(await importOriginal()), createProvider: () => provider };
});
setUpTestHome();
setUpTestDatabase();

beforeEach(() => {
  actions.length = 0;
  text = "1 textbox 'Code'";
  landing = "https://track.post.example/";
  next = landing;
  hasChanged = true;
  generate.mockReset();
});
afterEach(stopServices);

const answer = (rest: object) => {
  generate.mockResolvedValueOnce({ element: 0, key: "", fields: [], reason: "", ...rest });
};
const run = (id = "run") =>
  runEffect(
    useWebsite({
      id,
      modelChoice: { provider: "claude", model: null },
      address: "https://www.post.example/?p=1",
      goal: "The status",
      values: { code: "DF1" },
    }),
  );

it("fills in the value with the name that the AI gives, and ends with the page that shows the answer", async () => {
  answer({ action: "fill", fields: [{ element: 1, value: "code" }] });
  answer({ action: "press_key", element: 1, key: "Enter" });
  answer({ action: "found" });

  expect(await run()).toMatchObject({ isFound: true, problem: null, address: landing, text });
  expect(actions).toStrictEqual(["open run", "fill 1=DF1", "press Enter in 1", "close run"]);
});

it("types nothing that the AI writes itself, and tells it so", async () => {
  answer({ action: "fill", fields: [{ element: 1, value: "my secret" }] });
  answer({ action: "give_up", reason: "No way on" });

  expect(await run()).toMatchObject({ isFound: false, problem: "No way on" });
  expect(actions).toStrictEqual(["open run", "close run"]);
  expect(generate.mock.lastCall?.[0].prompt).toContain("There is no value");
});

it("does nothing on another website that a click leads to", async () => {
  next = "https://notpost.example/";
  answer({ action: "click", element: 1 });
  answer({ action: "fill", fields: [{ element: 1, value: "code" }] });
  answer({ action: "click", element: 1 });
  answer({ action: "give_up" });

  expect(await run()).toMatchObject({ isFound: false });
  expect(actions).toStrictEqual(["open run", "click 1", "close run"]);
});

it("tells the AI that a click did nothing", async () => {
  hasChanged = false;
  answer({ action: "click", element: 1 });
  answer({ action: "give_up" });

  await run();
  expect(generate.mock.lastCall?.[0].prompt).toContain("Nothing on the page changed");
});

it("stops when the AI never finds it", async () => {
  generate.mockResolvedValue({ action: "wait", element: 0, key: "", fields: [], reason: "" });

  expect(await run()).toMatchObject({
    isFound: false,
    problem: "The website took too many steps.",
  });
  expect(actions.at(-1)).toBe("close run");
});

it("leaves a browser for chats, so a second lookup has to wait", async () => {
  const waiting = Promise.withResolvers<unknown>();
  generate.mockReturnValue(waiting.promise);
  const first = run("one");
  await vi.waitFor(() => expect(generate).toHaveBeenCalledOnce());

  await expect(run("two")).rejects.toMatchObject({ _tag: "JobPostponed" });

  waiting.resolve({ action: "found", element: 0, key: "", fields: [], reason: "" });
  expect(await first).toMatchObject({ isFound: true });
});
