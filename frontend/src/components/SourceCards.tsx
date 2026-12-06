import { ExternalLink, Globe } from "lucide-react";
import type { Source } from "../types";

interface SourceCardsProps {
  sources: Source[];
  highlightedIndex?: number | null;
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function SourceCards({ sources, highlightedIndex }: SourceCardsProps) {
  if (!sources || sources.length === 0) {
    return null;
  }

  return (
    <div className="mb-4">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-zinc-400 uppercase">
        <Globe className="h-3.5 w-3.5 text-teal-400" />
        <span>Sources ({sources.length})</span>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {sources.map((source, index) => {
          const citationNum = index + 1;
          const isHighlighted = highlightedIndex === citationNum;
          return (
            <a
              key={`${source.url}-${index}`}
              id={`source-card-${citationNum}`}
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`group flex flex-col justify-between rounded-xl border p-3 transition-all ${
                isHighlighted
                  ? "border-teal-400/70 bg-teal-500/10 ring-1 ring-teal-400/40"
                  : "border-zinc-800 bg-zinc-900/70 hover:border-zinc-700 hover:bg-zinc-900"
              }`}
            >
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-teal-500/15 px-1.5 text-[11px] font-semibold text-teal-300 ring-1 ring-teal-500/30">
                    {citationNum}
                  </span>
                  <span className="truncate text-[11px] text-zinc-500">
                    {getHostname(source.url)}
                  </span>
                  <ExternalLink className="h-3 w-3 shrink-0 text-zinc-600 transition-colors group-hover:text-teal-400" />
                </div>

                <h4 className="line-clamp-2 text-xs font-semibold leading-snug text-zinc-200 group-hover:text-white">
                  {source.title}
                </h4>

                {source.snippet && (
                  <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-zinc-400">
                    {source.snippet}
                  </p>
                )}
              </div>
            </a>
          );
        })}
      </div>
    </div>
  );
}
