import {
  AlertTriangle,
  ArrowUp,
  PanelLeftOpen,
  Search,
  Sparkles,
  Square,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ChatMessageItem } from "./components/ChatMessageItem";
import { Sidebar } from "./components/Sidebar";
import type { ChatMessage, Source, Thread } from "./types";

const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || (import.meta.env.VITE_API_URL as string | undefined) || "https://source-line-backend.onrender.com").replace(/\/+$/, "");

const STARTER_PROMPTS = [
  "Compare Gemini 2.5 Flash and traditional RAG architectures for agentic search.",
  "Explain how FastAPI Server-Sent Events (SSE) work with React AbortController.",
  "What are the latest advances in fault-tolerant quantum error correction?",
  "How does PostgreSQL JSONB help store structured AI citations cleanly?",
];

interface ParsedSseEvent {
  event: string;
  data: Record<string, unknown>;
}

function parseSseChunk(rawBlock: string): ParsedSseEvent | null {
  const lines = rawBlock.split(/\r?\n/);
  let eventName = "message";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith("event:")) {
      eventName = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length === 0) {
    return null;
  }

  const rawData = dataLines.join("\n");
  try {
    return {
      event: eventName,
      data: JSON.parse(rawData) as Record<string, unknown>,
    };
  } catch {
    return {
      event: eventName,
      data: { text: rawData },
    };
  }
}

export function App() {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isLoadingThreads, setIsLoadingThreads] = useState(true);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = "auto";
    textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 180)}px`;
  }, [input]);

  const fetchThreads = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/api/threads`);
      if (!response.ok) {
        throw new Error(`Failed to load threads (${response.status})`);
      }
      const data = (await response.json()) as { threads?: Thread[] };
      setThreads(data.threads ?? []);
      setGlobalError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not reach backend server.";
      setGlobalError(msg);
    } finally {
      setIsLoadingThreads(false);
    }
  }, []);

  useEffect(() => {
    void fetchThreads();
  }, [fetchThreads]);

  const handleSelectThread = useCallback(async (threadId: string) => {
    if (isStreaming) {
      abortControllerRef.current?.abort();
    }
    setActiveThreadId(threadId);
    setIsLoadingMessages(true);
    setGlobalError(null);

    if (window.innerWidth < 768) {
      setSidebarOpen(false);
    }

    try {
      const response = await fetch(`${API_BASE}/api/threads/${threadId}/messages`);
      if (!response.ok) {
        throw new Error(`Failed to load messages (${response.status})`);
      }
      const data = (await response.json()) as { messages?: ChatMessage[] };
      setMessages(data.messages ?? []);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : "Failed to load thread messages.");
    } finally {
      setIsLoadingMessages(false);
    }
  }, [isStreaming]);

  const handleNewThread = useCallback(() => {
    if (isStreaming) {
      abortControllerRef.current?.abort();
    }
    setActiveThreadId(null);
    setMessages([]);
    setGlobalError(null);
    textareaRef.current?.focus();
    if (window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  }, [isStreaming]);

  const handleDeleteThread = useCallback(
    async (threadId: string) => {
      try {
        const response = await fetch(`${API_BASE}/api/threads/${threadId}`, {
          method: "DELETE",
        });
        if (!response.ok) {
          throw new Error(`Failed to delete thread (${response.status})`);
        }
        setThreads((prev) => prev.filter((t) => t.id !== threadId));
        if (activeThreadId === threadId) {
          setActiveThreadId(null);
          setMessages([]);
        }
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : "Failed to delete thread.");
      }
    },
    [activeThreadId],
  );

  const handleStopGeneration = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const submitPrompt = useCallback(
    async (promptText: string) => {
      const trimmed = promptText.trim();
      if (!trimmed || isStreaming) {
        return;
      }

      setGlobalError(null);
      setInput("");

      const userMessageId = `user-${Date.now()}`;
      const assistantMessageId = `assistant-${Date.now() + 1}`;

      setMessages((prev) => [
        ...prev,
        {
          id: userMessageId,
          role: "user",
          content: trimmed,
          sources: [],
        },
        {
          id: assistantMessageId,
          role: "assistant",
          content: "",
          sources: [],
          isStreaming: true,
          statusText: "Thinking...",
        },
      ]);

      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsStreaming(true);

      try {
        const response = await fetch(`${API_BASE}/api/chat/stream`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            thread_id: activeThreadId,
            message: trimmed,
          }),
          signal: controller.signal,
        });

        if (!response.ok || !response.body) {
          const detail = await response.text();
          throw new Error(detail || `Streaming request failed (${response.status})`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }

          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() ?? "";

          for (const block of blocks) {
            if (!block.trim()) continue;
            const parsed = parseSseChunk(block);
            if (!parsed) continue;

            const { event, data } = parsed;

            if (event === "thread") {
              const newThreadId = typeof data.thread_id === "string" ? data.thread_id : null;
              if (newThreadId) {
                setActiveThreadId(newThreadId);
                void fetchThreads();
              }
            } else if (event === "status") {
              const statusText = typeof data.text === "string" ? data.text : "Researching...";
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId ? { ...m, statusText } : m,
                ),
              );
            } else if (event === "sources") {
              const sources = Array.isArray(data.sources) ? (data.sources as Source[]) : [];
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId ? { ...m, sources } : m,
                ),
              );
            } else if (event === "token") {
              const tokenText = typeof data.text === "string" ? data.text : "";
              if (tokenText) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantMessageId
                      ? { ...m, content: m.content + tokenText, statusText: undefined }
                      : m,
                  ),
                );
              }
            } else if (event === "error") {
              const errMsg =
                typeof data.text === "string"
                  ? data.text
                  : typeof data.message === "string"
                    ? data.message
                    : "An unexpected error occurred.";
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId
                    ? { ...m, isStreaming: false, statusText: undefined, error: errMsg }
                    : m,
                ),
              );
            } else if (event === "done") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId
                    ? { ...m, isStreaming: false, statusText: undefined }
                    : m,
                ),
              );
              void fetchThreads();
            }
          }
        }

        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMessageId
              ? { ...m, isStreaming: false, statusText: undefined }
              : m,
          ),
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMessageId
                ? {
                    ...m,
                    isStreaming: false,
                    statusText: undefined,
                    content: m.content || "_Generation stopped by user._",
                  }
                : m,
            ),
          );
        } else {
          const errMsg = err instanceof Error ? err.message : "Stream failed.";
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMessageId
                ? {
                    ...m,
                    isStreaming: false,
                    statusText: undefined,
                    error: errMsg,
                  }
                : m,
            ),
          );
        }
      } finally {
        abortControllerRef.current = null;
        setIsStreaming(false);
        void fetchThreads();
      }
    },
    [activeThreadId, fetchThreads, isStreaming],
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitPrompt(input);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submitPrompt(input);
    }
  };

  const activeThread = threads.find((t) => t.id === activeThreadId);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#0d0f13] text-zinc-100">
      <Sidebar
        threads={threads}
        activeThreadId={activeThreadId}
        isOpen={sidebarOpen}
        isLoading={isLoadingThreads}
        onClose={() => setSidebarOpen(false)}
        onNewThread={handleNewThread}
        onSelectThread={(id) => void handleSelectThread(id)}
        onDeleteThread={(id) => void handleDeleteThread(id)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-800/80 bg-[#0d0f13]/90 px-4 backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-3">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                title="Open sidebar"
                aria-label="Open sidebar"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            )}
            <h1 className="truncate text-sm font-medium text-zinc-200">
              {activeThread?.title ?? "New Research Thread"}
            </h1>
          </div>

          <div className="flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/80 px-3 py-1 text-xs text-zinc-400">
            <Sparkles className="h-3.5 w-3.5 text-teal-400" />
            <span>Gemini 2.5 Flash</span>
          </div>
        </header>

        {globalError && (
          <div className="mx-auto mt-3 flex w-full max-w-3xl items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span className="flex-1">{globalError}</span>
          </div>
        )}

        <main className="flex-1 overflow-y-auto">
          {isLoadingMessages ? (
            <div className="mx-auto flex h-full max-w-3xl flex-col justify-center gap-4 px-4">
              <div className="h-16 animate-pulse rounded-2xl bg-zinc-900/80" />
              <div className="h-36 animate-pulse rounded-2xl bg-zinc-900/60" />
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center px-4 py-12 text-center">
              <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-500/15 text-teal-400 ring-1 ring-teal-500/30">
                <Search className="h-7 w-7" />
              </div>
              <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                Where curiosity meets verified sources
              </h2>
              <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-zinc-400">
                Ask complex technical or research questions. The assistant reasons across
                multi-step web searches and synthesizes grounded answers with inline citations.
              </p>

              <div className="mt-8 grid w-full grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void submitPrompt(prompt)}
                    className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 text-xs leading-relaxed text-zinc-300 transition-all hover:border-teal-500/40 hover:bg-zinc-900 hover:text-white"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="py-4">
              {messages.map((message) => (
                <ChatMessageItem key={message.id} message={message} />
              ))}
              <div ref={messagesEndRef} />
            </div>
          )}
        </main>

        <footer className="shrink-0 border-t border-zinc-800/70 bg-[#0d0f13] px-4 py-3.5">
          <form onSubmit={handleSubmit} className="mx-auto max-w-3xl">
            <div className="relative flex items-end gap-2 rounded-2xl border border-zinc-700/80 bg-[#14171f] p-2 shadow-lg transition-colors focus-within:border-teal-500/60">
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask anything... (Shift+Enter for new line)"
                disabled={isStreaming}
                className="max-h-44 min-h-[42px] flex-1 resize-none bg-transparent px-2.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none disabled:opacity-60"
              />

              {isStreaming ? (
                <button
                  type="button"
                  onClick={handleStopGeneration}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-red-500/20 px-3.5 text-xs font-semibold text-red-300 ring-1 ring-red-500/40 transition-colors hover:bg-red-500/30"
                  title="Stop generation"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-500 text-zinc-950 transition-all hover:bg-teal-400 disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500"
                  title="Send message"
                  aria-label="Send message"
                >
                  <ArrowUp className="h-4 w-4 stroke-[2.5]" />
                </button>
              )}
            </div>
            <p className="mt-2 text-center text-[11px] text-zinc-500">
              Answers are grounded with web search citations when available. Verify critical facts.
            </p>
          </form>
        </footer>
      </div>
    </div>
  );
}

export default App;
