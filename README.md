# ResearchAI — Full-Stack AI Research Assistant

A Perplexity & ChatGPT-style AI Research Assistant built with **FastAPI**, **Google Gemini (`gemini-2.5-flash`)**, **PostgreSQL**, and **React + TypeScript + Tailwind CSS**.

## Architecture

- **`backend/`**: FastAPI server with Server-Sent Events (`text/event-stream`), a bounded Reason → Act → Observe tool-calling loop (`MAX_TOOL_STEPS = 4`), `web_search` tool (live Tavily search with automatic built-in mock knowledge-base fallback), and PostgreSQL persistence via `psycopg[binary]`.
- **`frontend/`**: Vite + React + TypeScript + Tailwind CSS dark-mode UI with a collapsible thread sidebar, clickable citation source cards, Markdown & syntax-highlighted code blocks with copy buttons, live animated tool status indicator, and stream cancellation (`AbortController`).

## Prerequisites

- **Python 3.11+**
- **Node.js 20+**
- **PostgreSQL 14+** running locally or remotely (with a database created, e.g., `research_assistant`)
- A **Google Gemini API key** (`GEMINI_API_KEY`)
- *(Optional)* A **Tavily API key** (`TAVILY_API_KEY`) for live web search; omitted by default to use the built-in mock knowledge base.

## Setup

### 1. Backend Setup

```bash
cd backend
python -m venv .venv
```

Activate the virtual environment:

- **Windows (PowerShell)**:
  ```powershell
  .\.venv\Scripts\Activate.ps1
  ```
- **macOS / Linux**:
  ```bash
  source .venv/bin/activate
  ```

Install dependencies and configure environment variables:

```bash
pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env` with your credentials:

```env
GEMINI_API_KEY=your_gemini_api_key_here
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/research_assistant
# Optional: if omitted, web_search falls back to the built-in mock knowledge base
TAVILY_API_KEY=
```

Start the FastAPI server (tables `threads` and `messages` are auto-created on startup):

```bash
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

*(Alternatively, from the repository root: `uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000`)*

### 2. Frontend Setup

In a new terminal:

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** in your browser. Vite proxies `/api/*` requests directly to `http://127.0.0.1:8000`.

## API Endpoints

- `GET /api/health` — Health check
- `GET /api/threads` — List saved chat threads
- `GET /api/threads/{thread_id}/messages` — Load ordered messages and citations for a thread
- `DELETE /api/threads/{thread_id}` — Delete a thread (cascades to messages)
- `POST /api/chat/stream` — Stream `thread`, `status`, `sources`, `token`, `done`, and `error` SSE events

## Production Frontend Build

```bash
cd frontend
npm run build
```







