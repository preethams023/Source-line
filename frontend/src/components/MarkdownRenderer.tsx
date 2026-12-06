import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import remarkGfm from "remark-gfm";
import type { Source } from "../types";

interface MarkdownRendererProps {
  content: string;
  sources?: Source[];
  onCitationClick?: (citationNumber: number) => void;
}

function CodeBlock({
  language,
  code,
}: {
  language: string;
  code: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-zinc-800 bg-[#14171f]">
      <div className="flex items-center justify-between border-b border-zinc-800/90 bg-zinc-900/90 px-3.5 py-1.5 text-xs text-zinc-400">
        <span className="font-mono lowercase">{language || "text"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <SyntaxHighlighter
        language={language || "text"}
        style={oneDark}
        customStyle={{
          margin: 0,
          padding: "0.95rem 1rem",
          background: "transparent",
          fontSize: "0.84rem",
          lineHeight: "1.55",
        }}
        wrapLongLines
      >
        {code}
      </SyntaxHighlighter>
    </div>
  );
}

/**
 * Turn bare `[1]` / `[2]` citation markers outside code blocks into markdown links
 * `#citation-1` so they render as clickable inline citation chips.
 */
function linkifyCitations(markdown: string): string {
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, index) => {
      if (index % 2 === 1) {
        return segment;
      }
      return segment.replace(/\[(\d+)\](?!\(|\[|:)/g, "[`$1`](#citation-$1)");
    })
    .join("");
}

export function MarkdownRenderer({
  content,
  sources = [],
  onCitationClick,
}: MarkdownRendererProps) {
  const processedContent = linkifyCitations(content);

  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          code({ className, children, ...props }) {
            const match = /language-(\w+)/.exec(className || "");
            const rawCode = String(children).replace(/\n$/, "");
            const isBlock = Boolean(match) || rawCode.includes("\n");

            if (isBlock) {
              return <CodeBlock language={match?.[1] ?? "text"} code={rawCode} />;
            }

            return (
              <code
                className="rounded-md bg-zinc-800/90 px-1.5 py-0.5 font-mono text-[0.84em] text-teal-200"
                {...props}
              >
                {children}
              </code>
            );
          },
          a({ href, children }: { href?: string; children?: ReactNode }) {
            if (href && href.startsWith("#citation-")) {
              const num = Number.parseInt(href.replace("#citation-", ""), 10);
              const matchedSource = Number.isFinite(num) ? sources[num - 1] : undefined;

              if (matchedSource) {
                return (
                  <a
                    href={matchedSource.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => onCitationClick?.(num)}
                    title={matchedSource.title}
                    className="mx-0.5 inline-flex h-4.5 min-w-4.5 -translate-y-0.5 items-center justify-center rounded bg-teal-500/20 px-1 text-[10px] font-semibold text-teal-300 no-underline ring-1 ring-teal-500/40 transition-colors hover:bg-teal-500/35 hover:text-white"
                  >
                    {num}
                  </a>
                );
              }

              return (
                <span className="mx-0.5 inline-flex h-4.5 min-w-4.5 -translate-y-0.5 items-center justify-center rounded bg-zinc-800 px-1 text-[10px] font-semibold text-zinc-300 ring-1 ring-zinc-700">
                  {num}
                </span>
              );
            }

            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-teal-400 underline decoration-teal-500/40 underline-offset-3 transition-colors hover:text-teal-300"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {processedContent}
      </ReactMarkdown>
    </div>
  );
}
