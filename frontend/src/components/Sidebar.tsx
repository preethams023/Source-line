import { MessageSquare, PanelLeftClose, Plus, Trash2 } from "lucide-react";
import type { Thread } from "../types";

interface SidebarProps {
  threads: Thread[];
  activeThreadId: string | null;
  isOpen: boolean;
  isLoading: boolean;
  onClose: () => void;
  onNewThread: () => void;
  onSelectThread: (threadId: string) => void;
  onDeleteThread: (threadId: string) => void;
}

function formatRelativeDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  const diffMs = Date.now() - parsed.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return parsed.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function Sidebar({
  threads,
  activeThreadId,
  isOpen,
  isLoading,
  onClose,
  onNewThread,
  onSelectThread,
  onDeleteThread,
}: SidebarProps) {
  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-xs md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex flex-col border-r border-zinc-800/80 bg-[#111318] transition-all duration-200 ease-out md:static ${
          isOpen ? "w-72 translate-x-0" : "w-0 -translate-x-full overflow-hidden border-r-0 md:w-0"
        }`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-800/80 px-4">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-black ring-1 ring-zinc-700/80">
              <img
                src="/sl-logo.png"
                alt="Sourceline SL logo"
                className="h-full w-full object-contain"
              />
            </div>
            <span className="truncate text-sm font-semibold tracking-tight text-zinc-100">
              Sourceline
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={onNewThread}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-700/80 bg-zinc-900/90 px-3 py-2.5 text-sm font-medium text-zinc-100 shadow-xs transition-all hover:border-teal-500/50 hover:bg-zinc-800/90"
          >
            <Plus className="h-4 w-4 text-teal-400" />
            <span>New Thread</span>
          </button>
        </div>

        <div className="px-4 pb-2 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">
          Saved Threads
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-4">
          {isLoading ? (
            <div className="space-y-2 px-2 py-2">
              {[0, 1, 2].map((item) => (
                <div
                  key={item}
                  className="h-11 animate-pulse rounded-lg bg-zinc-800/60"
                />
              ))}
            </div>
          ) : threads.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-zinc-500">
              No saved conversations yet. Ask a question to start a new thread.
            </div>
          ) : (
            <ul className="space-y-1">
              {threads.map((thread) => {
                const isActive = thread.id === activeThreadId;
                return (
                  <li key={thread.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => onSelectThread(thread.id)}
                      className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 pr-9 text-left transition-colors ${
                        isActive
                          ? "bg-zinc-800/90 text-zinc-100 ring-1 ring-zinc-700/80"
                          : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
                      }`}
                    >
                      <MessageSquare
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          isActive ? "text-teal-400" : "text-zinc-500"
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium leading-snug">
                          {thread.title}
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-500">
                          {formatRelativeDate(thread.created_at)}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteThread(thread.id);
                      }}
                      className="absolute top-2 right-1.5 rounded-md p-1.5 text-zinc-500 opacity-0 transition-all group-hover:opacity-100 focus:opacity-100 hover:bg-red-500/15 hover:text-red-400"
                      title="Delete thread"
                      aria-label={`Delete thread ${thread.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>
    </>
  );
}