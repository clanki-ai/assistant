import { useEffect, useRef, useState } from "react";
import { clientTools, createChatClientOptions } from "@tanstack/ai-client";
import { fetchServerSentEvents, useChat } from "@tanstack/ai-react";
import { ArrowUp, Trash2 } from "lucide-react";

import Collapsible from "#/components/Collapsible.tsx";
import ThemeToggle from "#/components/ThemeToggle.tsx";
import { chatPersistence } from "#/lib/ai/chat-persistence.ts";
import { ontologyToolDefinitions } from "#/lib/ai/tools/definitions.ts";

const CHAT_ID = "ontology";

const chatOptions = createChatClientOptions({
  id: CHAT_ID,
  connection: fetchServerSentEvents("/api/chat"),
  tools: clientTools(...ontologyToolDefinitions),
  persistence: chatPersistence,
});

function formatPayload(value: unknown) {
  return JSON.stringify(value, null, 2);
}

export default function Chat() {
  const [input, setInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const { messages, sendMessage, isLoading, error, addToolApprovalResponse, clear } =
    useChat(chatOptions);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const text = input.trim();
    if (!text || isLoading) return;

    sendMessage(text);
    setInput("");
  };

  return (
    <div className="flex h-dvh flex-col bg-[var(--bg-base)]">
      <header className="flex shrink-0 items-center justify-between border-b border-[var(--line)] px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <h1 className="m-0 text-sm font-semibold tracking-tight text-[var(--sea-ink)]">ontology</h1>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={clear}
            disabled={messages.length === 0 || isLoading}
            aria-label="Clear conversation"
            title="Clear conversation"
            className="flex size-8 items-center justify-center rounded-lg text-[var(--sea-ink-soft)] transition-colors hover:text-[var(--sea-ink)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="size-4" aria-hidden />
          </button>
          <ThemeToggle />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto flex max-w-2xl flex-col gap-4">
          {messages.length === 0 ? (
            <p className="m-0 text-center text-sm text-[var(--sea-ink-soft)]">
              Ask about the schema, or request new entities and links.
            </p>
          ) : (
            messages.map((message) => (
              <article
                key={message.id}
                className={`flex flex-col gap-1 ${message.role === "user" ? "items-end" : "items-start"}`}
              >
                {message.parts.map((part, index) => {
                  if (part.type === "thinking") {
                    return (
                      <Collapsible key={index} label="Thinking" variant="subtle">
                        <p className="m-0 whitespace-pre-wrap text-[11px] leading-relaxed text-[var(--sea-ink-soft)]">
                          {part.content}
                        </p>
                      </Collapsible>
                    );
                  }

                  if (part.type === "text") {
                    return (
                      <div
                        key={index}
                        className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                          message.role === "user"
                            ? "bg-[var(--user-bubble-bg)] text-[var(--user-bubble-fg)]"
                            : "text-[var(--sea-ink)]"
                        }`}
                      >
                        {part.content}
                      </div>
                    );
                  }

                  if (part.type === "tool-call") {
                    const needsApproval =
                      part.state === "approval-requested" && part.approval != null;

                    return (
                      <div key={part.id} className="space-y-1.5">
                        <Collapsible
                          label={part.name}
                          variant="subtle"
                          forceOpen={needsApproval}
                        >
                          {part.input ? (
                            <pre className="m-0 overflow-x-auto whitespace-pre-wrap text-[11px] text-[var(--sea-ink-soft)]">
                              {formatPayload(part.input)}
                            </pre>
                          ) : null}
                          {part.output ? (
                            <pre className="m-0 mt-1.5 overflow-x-auto whitespace-pre-wrap text-[11px] text-[var(--sea-ink-soft)]">
                              {formatPayload(part.output)}
                            </pre>
                          ) : null}
                        </Collapsible>
                        {needsApproval ? (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                addToolApprovalResponse({
                                  id: part.approval!.id,
                                  approved: true,
                                })
                              }
                              className="rounded-lg bg-[var(--palm)] px-3 py-1.5 text-xs font-medium text-white"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                addToolApprovalResponse({
                                  id: part.approval!.id,
                                  approved: false,
                                })
                              }
                              className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-medium text-[var(--sea-ink)]"
                            >
                              Deny
                            </button>
                          </div>
                        ) : null}
                      </div>
                    );
                  }

                  if (part.type === "tool-result") {
                    const label = part.state === "error" ? "error" : "result";

                    return (
                      <Collapsible
                        key={`${part.toolCallId}-${index}`}
                        label={label}
                        variant="subtle"
                      >
                        {part.state === "error" && part.error ? (
                          <p className="m-0 text-[11px] text-red-600">{part.error}</p>
                        ) : (
                          <pre className="m-0 overflow-x-auto whitespace-pre-wrap text-[11px] text-[var(--sea-ink-soft)]">
                            {typeof part.content === "string"
                              ? part.content
                              : formatPayload(part.content)}
                          </pre>
                        )}
                      </Collapsible>
                    );
                  }

                  return null;
                })}
              </article>
            ))
          )}

          {isLoading ? <p className="m-0 text-sm text-[var(--sea-ink-soft)]">Thinking…</p> : null}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {error ? (
        <p role="alert" className="shrink-0 px-4 py-2 text-center text-sm text-red-600">
          {error.message}
        </p>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-[var(--line)] bg-[var(--bg-base)] px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div className="mx-auto flex max-w-2xl items-end gap-2 rounded-2xl border border-[var(--line)] bg-[var(--surface-strong)] p-2">
          <input
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Message ontology…"
            disabled={isLoading}
            className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-base text-[var(--sea-ink)] outline-none placeholder:text-[var(--sea-ink-soft)]"
          />
          <button
            type="submit"
            disabled={!input.trim() || isLoading}
            aria-label="Send message"
            className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-[var(--user-bubble-bg)] text-[var(--user-bubble-fg)] transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowUp className="size-4" aria-hidden />
          </button>
        </div>
      </form>
    </div>
  );
}
