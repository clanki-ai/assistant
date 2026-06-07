import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type MarkdownContentProps = {
  content: string;
  variant: "assistant" | "user";
};

export default function MarkdownContent({ content, variant }: MarkdownContentProps) {
  return (
    <div
      className={`chat-markdown ${variant === "user" ? "chat-markdown-user" : "chat-markdown-assistant"}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          pre: ({ children }) => (
            <pre className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-[0.85em] leading-relaxed">
              {children}
            </pre>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
