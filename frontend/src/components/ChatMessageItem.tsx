import { AlertCircle, Check, Copy, Search, Sparkles, User } from "lucide-react";
import { useState } from "react";
import type { ChatMessage } from "../types";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { SourceCards } from "./SourceCards";

interface ChatMessageItemProps {
  message: ChatMessage;
}

export function ChatMessageItem({ message }: ChatMessageItemProps) {
  const [copied, setCopied] = useState(false);
  const [highlightedCitation, setHighlightedCitation] = useState<number | null>(null);

  const handleCopyAnswer = async () => {
    if (!message.content) return;
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  if (message.role === "user") {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-3">
        <div className="flex items-start justify-end gap-3">
          <div className="max-w-[85%] rounded-2xl rounded-tr-sm border border-zinc-700/70 bg-zinc-800/90 px-4 py-3 text-sm leading-relaxed text-zinc-100 shadow-xs">
            <p className="whitespace-pre-wrap">{message.content}</p>
          </div>
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-300 ring-1 ring-zinc-700">
            <User className="h-4 w-4" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-4">
      <div className="flex items-start gap-3.5">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-500/15 text-teal-400 ring-1 ring-teal-500/30">
          <Sparkles className="h-4 w-4" />
        </div>

        <div className="min-w-0 flex-1">
          {message.isStreaming && message.statusText && (
            <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-teal-500/30 bg-teal-500/10 px-3 py-1 text-xs font-medium text-teal-300">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-teal-400" />
              </span>
              <Search className="h-3.5 w-3.5 animate-pulse" />
              <span>{message.statusText}</span>
            </div>
          )}

          {message.sources && message.sources.length > 0 && (
            <SourceCards
              sources={message.sources}
              highlightedIndex={highlightedCitation}
            />
          )}

          {message.content ? (
            <div className="rounded-2xl border border-zinc-800/70 bg-[#12151c]/80 px-4 py-3.5">
              <MarkdownRenderer
                content={message.content}
                sources={message.sources}
                onCitationClick={(num) => {
                  setHighlightedCitation(num);
                  window.setTimeout(() => setHighlightedCitation(null), 2000);
                }}
              />
              {message.isStreaming && (
                <span className="ml-1 inline-block h-4 w-1.5 animate-pulse rounded-xs bg-teal-400 align-middle" />
              )}
            </div>
          ) : message.isStreaming ? (
            <div className="flex items-center gap-2 rounded-2xl border border-zinc-800/70 bg-[#12151c]/80 px-4 py-4 text-sm text-zinc-400">
              <div className="flex gap-1">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-400 [animation-delay:-0.3s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-400 [animation-delay:-0.15s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-teal-400" />
              </div>
              <span>Synthesizing answer...</span>
            </div>
          ) : null}

          {message.error && (
            <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{message.error}</span>
            </div>
          )}

          {!message.isStreaming && message.content && (
            <div className="mt-2 flex items-center justify-end">
              <button
                type="button"
                onClick={handleCopyAnswer}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy answer</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
