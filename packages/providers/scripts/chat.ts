import { join } from "node:path";
import { createInterface } from "node:readline/promises";

import { getClankiHome, loadCheckoutHome } from "@clanki/home";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import { z } from "zod";

import {
  type AgentTool,
  type AiProvider,
  createProvider,
  isProviderName,
  MemoryToolCallStore,
  PROVIDER_NAMES,
  type SessionEvent,
} from "../src/index.ts";

const USAGE = `Usage: pnpm --filter @clanki/providers chat <${PROVIDER_NAMES.join("|")}> [command]

  chat      talk to it, with tools for a made-up shopping list (the default)
  status    show the sign-in
  sign-in
  sign-out
  models    list the models of the account

AI_MODEL chooses a model.`;

const terminal = createInterface({ input: process.stdin, output: process.stdout });

const shoppingList = new Set(["milk", "eggs"]);
const itemSchema = z.object({ name: z.string() });
const tools: AgentTool[] = [
  {
    name: "list_items",
    description: "Lists the shopping list.",
    inputSchema: z.object({}),
    needsApproval: false,
    execute: () => Effect.sync(() => [...shoppingList]),
  },
  {
    name: "add_item",
    description: "Adds an item to the shopping list. The app asks the user for approval.",
    inputSchema: itemSchema,
    needsApproval: true,
    execute: (input) =>
      Effect.sync(() => {
        shoppingList.add(itemSchema.parse(input).name);
        return { added: true };
      }),
  },
];

async function chat(provider: AiProvider): Promise<void> {
  const session = provider.openSession({
    systemPrompt: "You help the user with a shopping list. Keep answers short.",
    tools,
    questions: true,
    toolCalls: new MemoryToolCallStore(),
    ...(process.env.AI_MODEL ? { model: process.env.AI_MODEL } : {}),
  });
  process.on("SIGINT", () => void Effect.runPromise(session.stop));
  terminal.on("SIGINT", () => void Effect.runPromise(session.stop));
  console.info(`Session ${session.id}. Ctrl+C stops an answer, an empty line ends the chat.`);

  for (;;) {
    const text = await terminal.question("\n> ");
    if (!text) {
      return;
    }
    await Effect.runPromise(
      session.send({ text }).pipe(
        Effect.flatMap(
          Stream.runForEach(
            Effect.fnUntraced(function* (event) {
              show(event);
              if (event.type === "tool-call" && event.needsApproval) {
                const answer = yield* Effect.promise(() => terminal.question("Run this? [y/N] "));
                yield* session.decide(event.id, answer === "y");
              }
              if (event.type === "question") {
                const reply = yield* Effect.promise(() => terminal.question("Your answer: "));
                yield* session.answer(event.id, { type: "message", text: reply });
              }
            }),
          ),
        ),
        Effect.catch(({ code, message }) =>
          Effect.sync(() => console.error(`\n[${code}] ${message}`)),
        ),
        Effect.scoped,
      ),
    );
  }
}

function show(event: SessionEvent): void {
  switch (event.type) {
    case "text":
      process.stdout.write(event.delta);
      break;
    case "reasoning":
      process.stdout.write(`\u001B[2m${event.delta}\u001B[0m`);
      break;
    default:
      console.info(`\n${JSON.stringify(event)}`);
  }
}

async function main(): Promise<void> {
  const [name = "", command = "chat"] = process.argv.slice(2);
  if (!isProviderName(name)) {
    console.info(USAGE);
    return;
  }
  loadCheckoutHome();
  const provider = createProvider(name, {
    dataDirectory: join(process.cwd(), ".data"),
    clankiHome: getClankiHome(),
  });

  switch (command) {
    case "chat":
      await chat(provider);
      break;
    case "sign-in":
      await Effect.runPromise(
        provider.signIn({
          onUrl: (url) => console.info(`Open this page to sign in to ${name}:\n\n${url}\n`),
          readCode: () => terminal.question("Code: "),
        }),
      );
      console.info(await Effect.runPromise(provider.status));
      break;
    case "sign-out":
      if (provider.sharesSignIn) {
        const answer = await terminal.question(
          `This signs out the ${provider.displayName} program for everything on this machine. Go on? [y/N] `,
        );
        if (answer !== "y") {
          break;
        }
      }
      await Effect.runPromise(provider.signOut);
      console.info(await Effect.runPromise(provider.status));
      break;
    case "status":
      console.info(await Effect.runPromise(provider.status));
      break;
    case "models":
      console.info(await Effect.runPromise(provider.models));
      break;
    default:
      console.info(USAGE);
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  terminal.close();
}
