import * as Effect from "effect/Effect";
import { act, createElement, useEffect, useEffectEvent } from "react";
import { create } from "react-test-renderer";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { ClientContext, useMutation } from "@clanki/client/react";
import { client } from "./client.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("ends a request that waits when its component goes away", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const onInterrupt = vi.fn<() => void>();
  const waitForever = Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(onInterrupt)));

  function Waiting() {
    const outcome = useMutation(waitForever);
    const wait = useEffectEvent(() => outcome.run());
    const stopWaiting = useEffectEvent(() => outcome.cancel());
    // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- holds the request while it is shown, as the sign-in of a provider does
    useEffect(() => {
      wait();
      return () => stopWaiting();
    }, []);
    return null;
  }

  const screen = await act(() =>
    // oxlint-disable-next-line typescript/no-deprecated -- the other renderers need a browser, whose stand-ins install a second Vitest
    create(createElement(ClientContext, { value: client }, createElement(Waiting))),
  );
  expect(onInterrupt).not.toHaveBeenCalled();
  act(() => {
    screen.unmount();
  });
  expect(onInterrupt).toHaveBeenCalledOnce();
});
