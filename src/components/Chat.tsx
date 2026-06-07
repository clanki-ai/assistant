import { useState } from 'react'
import { fetchServerSentEvents, useChat } from '@tanstack/ai-react'

export default function Chat() {
  const [input, setInput] = useState('')

  const { messages, sendMessage, isLoading, error } = useChat({
    connection: fetchServerSentEvents('/api/chat'),
  })

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    const text = input.trim()
    if (!text || isLoading) return

    sendMessage(text)
    setInput('')
  }

  return (
    <div className="island-shell flex min-h-[min(70vh,42rem)] flex-col overflow-hidden rounded-2xl">
      <div className="border-b border-[var(--line)] px-4 py-3 sm:px-5">
        <p className="m-0 text-sm font-semibold text-[var(--sea-ink)]">
          Workers AI chat
        </p>
        <p className="m-0 mt-1 text-sm text-[var(--sea-ink-soft)]">
          Powered by Cloudflare Workers AI via TanStack AI.
        </p>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        {messages.length === 0 ? (
          <p className="m-0 text-sm text-[var(--sea-ink-soft)]">
            Ask a question to start the conversation.
          </p>
        ) : (
          messages.map((message) => (
            <article
              key={message.id}
              className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                message.role === 'assistant'
                  ? 'mr-auto border border-[var(--line)] bg-[var(--surface-strong)] text-[var(--sea-ink)]'
                  : 'ml-auto bg-[linear-gradient(135deg,var(--lagoon),var(--lagoon-deep))] text-white'
              }`}
            >
              <p className="m-0 mb-1 text-xs font-semibold uppercase tracking-wide opacity-80">
                {message.role === 'assistant' ? 'Assistant' : 'You'}
              </p>
              <div className="space-y-2">
                {message.parts.map((part, index) => {
                  if (part.type === 'thinking') {
                    return (
                      <p
                        key={index}
                        className="m-0 text-xs italic opacity-80"
                      >
                        Thinking: {part.content}
                      </p>
                    )
                  }

                  if (part.type === 'text') {
                    return (
                      <p key={index} className="m-0 whitespace-pre-wrap">
                        {part.content}
                      </p>
                    )
                  }

                  return null
                })}
              </div>
            </article>
          ))
        )}

        {isLoading ? (
          <p className="m-0 text-sm text-[var(--sea-ink-soft)]">Thinking…</p>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="border-t border-[var(--line)] px-4 py-3 text-sm text-red-600 sm:px-5"
        >
          {error.message}
        </p>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="border-t border-[var(--line)] p-4 sm:p-5"
      >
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
  )
}
