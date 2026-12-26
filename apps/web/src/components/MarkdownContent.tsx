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

/** Images that are in the page already, or in a chat. */
const LOCAL_IMAGE = /^(?:data:image\/|blob:|\/api\/chats\/[\w-]+\/images\/[\w-]+$)/;

/**
 * Loading an image tells its server the address, without a click. A mail that the assistant read
 * could have it write an address with the user's data in it, so other images are only a link.
 */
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
    <pre className="overflow-x-auto rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5 text-[0.85em] leading-relaxed">
      {children}
    </pre>
  );
}

export function MarkdownContent({ content, variant }: MarkdownContentProps) {
  return (
    <div
      className={`chat-markdown ${variant === "user" ? "chat-markdown-user" : "chat-markdown-assistant"}`}
    >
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
