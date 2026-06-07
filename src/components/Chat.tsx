import { useMemo, useState } from "react";
import { clientTools, createChatClientOptions } from "@tanstack/ai-client";
import { fetchServerSentEvents, useChat } from "@tanstack/ai-react";

import { CHAT_MODEL_OPTIONS, DEFAULT_CHAT_MODEL, type ChatModelId } from "#/lib/ai/models.ts";
import { ontologyToolDefinitions } from "#/lib/ai/tools/definitions.ts";

function formatToolPayload(value: unknown) {
  return JSON.stringify(value, null, 2);
}

export default function Chat() {
  const [input, setInput] = useState("");
  const [model, setModel] = useState<ChatModelId>(DEFAULT_CHAT_MODEL);

  const chatOptions = useMemo(
    () =>
      createChatClientOptions({
        connection: fetchServerSentEvents("/api/chat"),
        tools: clientTools(...ontologyToolDefinitions),
        forwardedProps: { model },
      }),
    [model],
  );

  const { messages, sendMessage, isLoading, error, addToolApprovalResponse } = useChat(chatOptions);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const text = input.trim();
    if (!text || isLoading) return;

    sendMessage(text);
    setInput("");
  };

  return (
    <div className="island-shell flex min-h-[min(70vh,42rem)] flex-col overflow-hidden rounded-2xl">
      <div className="border-b border-[var(--line)] px-4 py-3 sm:px-5">
        <p className="m-0 text-sm font-semibold text-[var(--sea-ink)]">Ontology assistant</p>
        <p className="m-0 mt-1 text-sm text-[var(--sea-ink-soft)]">
          Chat with Workers AI and manage entities and links via tools.
        </p>
        <label className="mt-3 block text-sm text-[var(--sea-ink-soft)]">
          <span className="mb-1 block font-medium text-[var(--sea-ink)]">Model</span>
          <select
            value={model}
            onChange={(event) => setModel(event.target.value as ChatModelId)}
            disabled={isLoading}
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--surface-strong)] px-3 py-2 text-sm text-[var(--sea-ink)] outline-none ring-[var(--lagoon)] focus:ring-2 disabled:opacity-60 sm:max-w-md"
          >
            {CHAT_MODEL_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label} — {option.description}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        {messages.length === 0 ? (
          <p className="m-0 text-sm text-[var(--sea-ink-soft)]">
            Ask about the schema, or request new entities and links.
          </p>
        ) : (
          messages.map((message) => (
            <article
              key={message.id}
              className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                message.role === "assistant"
                  ? "mr-auto border border-[var(--line)] bg-[var(--surface-strong)] text-[var(--sea-ink)]"
                  : "ml-auto bg-[linear-gradient(135deg,var(--lagoon),var(--lagoon-deep))] text-white"
              }`}
            >
              <p className="m-0 mb-1 text-xs font-semibold uppercase tracking-wide opacity-80">
                {message.role === "assistant" ? "Assistant" : "You"}
              </p>
              <div className="space-y-2">
                {message.parts.map((part, index) => {
                  if (part.type === "thinking") {
                    return (
                      <p key={index} className="m-0 text-xs italic opacity-80">
                        Thinking: {part.content}
                      </p>
                    );
                  }

                  if (part.type === "text") {
                    return (
                      <p key={index} className="m-0 whitespace-pre-wrap">
                        {part.content}
                      </p>
                    );
                  }

                  if (part.type === "tool-call") {
                    return (
                      <div
                        key={part.id}
                        className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 text-xs"
                      >
                        <p className="m-0 font-semibold text-[var(--sea-ink)]">Tool: {part.name}</p>
                        {part.input ? (
                          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-[var(--sea-ink-soft)]">
                            {formatToolPayload(part.input)}
                          </pre>
                        ) : null}
                        {part.state === "approval-requested" && part.approval ? (
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                addToolApprovalResponse({
                                  id: part.approval!.id,
                                  approved: true,
                                })
                              }
                              className="rounded-lg bg-[var(--palm)] px-3 py-1.5 font-semibold text-white"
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
                              className="rounded-lg border border-[var(--line)] px-3 py-1.5 font-semibold text-[var(--sea-ink)]"
                            >
                              Deny
                            </button>
                          </div>
                        ) : null}
                        {part.output ? (
                          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-[var(--sea-ink-soft)]">
                            {formatToolPayload(part.output)}
                          </pre>
                        ) : null}
                      </div>
                    );
                  }

                  if (part.type === "tool-result") {
                    return (
                      <div
                        key={`${part.toolCallId}-${index}`}
                        className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 text-xs"
                      >
                        <p className="m-0 font-semibold text-[var(--sea-ink)]">
                          {part.state === "error" ? "Tool error" : "Tool result"}
                        </p>
                        {part.state === "error" && part.error ? (
                          <p className="m-0 mt-2 text-red-600">{part.error}</p>
                        ) : (
                          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-[var(--sea-ink-soft)]">
                            {typeof part.content === "string"
                              ? part.content
                              : formatToolPayload(part.content)}
                          </pre>
                        )}
                      </div>
                    );
                  }

                  return null;
                })}
              </div>
            </article>
          ))
        )}

        {isLoading ? <p className="m-0 text-sm text-[var(--sea-ink-soft)]">Thinking…</p> : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="border-t border-[var(--line)] px-4 py-3 text-sm text-red-600 sm:px-5"
        >
          {error.message}
        </p>
      ) : null}

      <form onSubmit={handleSubmit} className="border-t border-[var(--line)] p-4 sm:p-5">
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Type a message…"
            disabled={isLoading}
            className="min-w-0 flex-1 rounded-xl border border-[var(--line)] bg-[var(--surface-strong)] px-4 py-2.5 text-sm text-[var(--sea-ink)] outline-none ring-[var(--lagoon)] placeholder:text-[var(--sea-ink-soft)] focus:ring-2"
          />
          <button
            type="submit"
            disabled={!input.trim() || isLoading}
            className="rounded-xl bg-[var(--palm)] px-4 py-2.5 text-sm font-semibold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
          >
            Send
          </button>
        </div>
      </form>
    </div>
  );
}
