# @clanki/providers

Runs a chat or an automation step on an AI vendor's own agent, on the user's own account there. The
vendor keeps the conversation and the loop; the app passes in its tools and gets a stream of events.
`src/types.ts` is the whole interface.

```ts
const provider = createProvider("claude", { dataDirectory, clankiHome: getClankiHome() });
const session = provider.openSession({ systemPrompt, tools, toolCalls });

const answer = Effect.gen(function* () {
  const events = yield* session.send({ text: "What do I need?" });
  yield* Stream.runForEach(events, (event) =>
    event.type === "tool-call" && event.needsApproval
      ? // Ask the user, then:
        session.decide(event.id, approved)
      : Effect.void,
  );
}).pipe(Effect.scoped);
```

The scope owns the answer: when it closes, the answer stops, and the vendor's process or request is
over. `src/errors.ts` has the errors that the stream can fail with.

`status` tells in plain words whether a vendor can run on this machine and is signed in. It always
answers within a few seconds. A new vendor needs an entry in `src/index.ts` and no change in the app.
`src/testing/scripted-provider.ts` stands in for a vendor in tests of the app.

Try one in the terminal with `pnpm --filter @clanki/providers chat claude`.

## What keeps the agent in

The text that an agent reads (mail, rows) can try to make it do things. These hold regardless:

- **Approval**, `src/tool-gate.ts`: every tool of the app runs through `run()` of the gate, which
  waits for the user itself, and runs the recorded input once. `src/tool-calls.ts` describes the
  states of a call. The app has to store them, so that a call cannot run again after a restart.
- **Claude**, `src/claude/lockdown.ts`: the options that take away Claude Code's own tools and the
  user's configuration, and the guard that ends a turn when another tool shows up.
- **Grok**, `createAgentOptions()` in `src/grok/index.ts` and `src/grok/tool-guard.ts`: the same.

`src/testing/session-contract.ts` tests this for both, with the real SDKs and the real Claude Code
against stand-ins for the vendors' servers. Run it after every SDK upgrade.

## What to know

- Claude runs through the `claude` program on this machine, so signing out here signs it out
  everywhere. An administrator's policy for Claude Code still applies.
- Claude Code keeps conversations in its own configuration folder and deletes old ones, after 30
  days by default. The session then fails with `session-lost`.
- Grok's backend can run tools at the vendor, such as web search. The guard ends a turn that did so,
  but only after the fact.
- Sign-ins for Grok are in `~/.clanki/providers/grok`, or under `CLANKI_HOME`.
