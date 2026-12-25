import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type MarkdownContentProps = {
  content: string;
  variant: "assistant" | "user";
};

function MarkdownLink({ href, children }: { href?: string; children?: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

function MarkdownPre({ children }: { children?: ReactNode }) {
  return (
    <pre className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-[0.85em] leading-relaxed">
      {children}
    </pre>
  );
}

export default function MarkdownContent({ content, variant }: MarkdownContentProps) {
  return (
    <div
      className={`chat-markdown ${variant === "user" ? "chat-markdown-user" : "chat-markdown-assistant"}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: MarkdownLink,
          pre: MarkdownPre,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
