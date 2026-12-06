export interface Thread {
  id: string;
  title: string;
  created_at: string;
}

export interface Source {
  title: string;
  url: string;
  snippet: string;
}

export interface ChatMessage {
  id: string | number;
  thread_id?: string;
  role: "user" | "assistant";
  content: string;
  sources: Source[];
  created_at?: string;
  isStreaming?: boolean;
  statusText?: string;
  error?: string;
}
