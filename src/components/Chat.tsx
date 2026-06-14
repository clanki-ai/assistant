import { useEffect, useRef, useState } from "react";
import { clientTools, createChatClientOptions } from "@tanstack/ai-client";
import { fetchServerSentEvents, useChat } from "@tanstack/ai-react";
import { ArrowUp, Trash2 } from "lucide-react";

import AppHeader from "#/components/AppHeader.tsx";
import MarkdownContent from "#/components/MarkdownContent.tsx";
import { chatPersistence } from "#/lib/ai/chat-persistence.ts";
import { ontologyToolDefinitions } from "#/lib/ai/tools/definitions.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";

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

    void sendMessage(text);
    setInput("");
  };

  return (
    <div className="flex h-dvh flex-col bg-background">
      <AppHeader
        title="ontology"
        actions={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={clear}
            disabled={messages.length === 0 || isLoading}
            aria-label="Clear conversation"
            title="Clear conversation"
          >
            <Trash2 className="size-4" aria-hidden />
          </Button>
        }
      />

      <ScrollArea className="flex-1">
        <div className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-6">
          {messages.length === 0 ? (
            <p className="m-0 text-center text-sm text-muted-foreground">
              Ask about the schema, or request new entities and links.
            </p>
          ) : (
            messages.map((message) => (
              <article
                key={message.id}
                className={`flex flex-col gap-1 ${message.role === "user" ? "items-end" : "items-start"}`}
              >
                {message.parts.map((part, index) => {
                  if (part.type === "thinking" || part.type === "tool-result") {
                    return null;
                  }

                  if (part.type === "text") {
                    const isUser = message.role === "user";

                    return (
                      <div
                        key={index}
                        className={`max-w-[90%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                          isUser ? "bg-primary text-primary-foreground" : "text-foreground"
                        }`}
                      >
                        <MarkdownContent
                          content={part.content}
                          variant={isUser ? "user" : "assistant"}
                        />
                      </div>
                    );
                  }

                  if (part.type === "tool-call") {
                    const needsApproval =
                      part.state === "approval-requested" && part.approval != null;

                    if (!needsApproval) {
                      return null;
                    }

                    return (
                      <Card key={part.id} className="w-full max-w-[90%]">
                        <CardHeader className="pb-2">
                          <CardTitle className="text-sm">
                            Approve {part.name.replaceAll("_", " ")}?
                          </CardTitle>
                        </CardHeader>
                        {part.input ? (
                          <CardContent className="pt-0">
                            <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-3 text-[11px] text-muted-foreground">
                              {formatPayload(part.input)}
                            </pre>
                          </CardContent>
                        ) : null}
                        <CardFooter className="gap-2">
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              void addToolApprovalResponse({
                                id: part.approval!.id,
                                approved: true,
                              });
                            }}
                          >
                            Approve
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              void addToolApprovalResponse({
                                id: part.approval!.id,
                                approved: false,
                              });
                            }}
                          >
                            Deny
                          </Button>
                        </CardFooter>
                      </Card>
                    );
                  }

                  return null;
                })}
              </article>
            ))
          )}

          {isLoading ? <p className="m-0 text-sm text-muted-foreground">Thinking…</p> : null}

          <div ref={messagesEndRef} />
        </div>
      </ScrollArea>

      {error ? (
        <div className="shrink-0 px-4 py-2">
          <Alert variant="destructive">
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-border bg-background px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div className="mx-auto flex max-w-2xl items-center gap-2">
          <Input
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Message ontology…"
            disabled={isLoading}
            className="flex-1"
          />
          <Button
            type="submit"
            size="icon"
            disabled={!input.trim() || isLoading}
            aria-label="Send message"
          >
            <ArrowUp className="size-4" aria-hidden />
          </Button>
        </div>
      </form>
    </div>
  );
}
