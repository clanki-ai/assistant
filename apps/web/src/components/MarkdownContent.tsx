import { createContext, type ReactNode, useContext } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";

type MarkdownContentProps = {
  content: string;
  variant: "assistant" | "user";
};

const InsideLink = createContext(false);

function MarkdownLink({ href, children }: { href?: string | undefined; children?: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      <InsideLink value>{children}</InsideLink>
    </a>
  );
}

const LOCAL_IMAGE = /^(?:data:image\/|blob:|\/api\/chats\/[\w-]+\/images\/[\w-]+$)/;

/** Loading an image could send the user's data to a stranger, whose mail the assistant read. */
function MarkdownImage({ src, alt }: { src?: unknown; alt?: string | undefined }) {
  const isInsideLink = useContext(InsideLink);
  if (typeof src !== "string") {
    return alt;
  }
  if (LOCAL_IMAGE.test(src)) {
    return <img src={src} alt={alt} />;
  }
  const label = alt ? `${alt} (${src})` : src;
  return isInsideLink ? (
    label
  ) : (
    <MarkdownLink href={defaultUrlTransform(src)}>{label}</MarkdownLink>
  );
}

function MarkdownPre({ children }: { children?: ReactNode }) {
  return (
    <pre className="overflow-x-auto rounded-xl border border-border bg-background px-3 py-2.5 text-[0.85em] leading-relaxed">
      {children}
    </pre>
  );
}

export function MarkdownContent({ content, variant }: MarkdownContentProps) {
  return (
    <div className={variant === "user" ? "chat-markdown chat-markdown-user" : "chat-markdown"}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        // The default removes `data:` images. `MarkdownImage` checks every image itself.
        urlTransform={(url, key) => (key === "src" ? url : defaultUrlTransform(url))}
        components={{
          a: MarkdownLink,
          img: MarkdownImage,
          pre: MarkdownPre,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
