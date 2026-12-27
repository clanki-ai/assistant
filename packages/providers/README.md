# @clanki/providers

Runs a chat or an automation step on an AI vendor's own agent, on the user's own account there. The
vendor keeps the conversation and the loop; the app passes in its tools and gets a stream of events.
`src/types.ts` is the whole interface. Try one in the terminal with
`pnpm --filter @clanki/providers chat claude`.

## What keeps the agent in

The text that an agent reads (mail, rows) can try to make it do things. These hold regardless:

- **Approval**, `src/tool-gate.ts`: every tool of the app runs through `run()` of the gate, which
  waits for the user itself, and runs the recorded input once. The app has to store the calls, so that
  none can run again after a restart.
- **Claude**, `src/claude/lockdown.ts`: the options that take away Claude Code's own tools and the
  user's configuration, and the guard that ends a turn when another tool shows up.
- **Grok**, `createAgentOptions()` in `src/grok/index.ts` and `src/grok/tool-guard.ts`: the same. But
  Grok's backend can run tools at the vendor, such as web search. The guard ends a turn that did so
  only after the fact.

`src/testing/session-contract.ts` tests this for both, with the real SDKs and the real Claude Code
against stand-ins for the vendors' servers. Run it after every SDK upgrade.

## What to know

- An administrator's policy for Claude Code still applies.
- Claude Code keeps conversations in its own configuration folder and deletes old ones, after 30
  days by default. The session then fails with `session-lost`.
