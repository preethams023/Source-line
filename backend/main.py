"""Streaming FastAPI backend for the AI Research Assistant."""

from __future__ import annotations

import asyncio
import json
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, AsyncIterator

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

try:
    from . import db
    from .tools import web_search
except ImportError:  # Allow running from inside backend/ (`uvicorn main:app`)
    import db  # type: ignore[no-redef]
    from tools import web_search  # type: ignore[no-redef]

load_dotenv(Path(__file__).with_name(".env"))
load_dotenv()

logger = logging.getLogger(__name__)

MODEL_NAME = "gemini-3.5-flash-lite"
MAX_TOOL_STEPS = 4

SYSTEM_INSTRUCTION = """You are an accurate, concise AI Research Assistant in the style of Perplexity and ChatGPT.

Guidelines:
1. Decide whether external factual verification or recent information is needed. When helpful, call `web_search` with focused search queries before answering. You may call `web_search` across multiple steps if you need to refine or follow up on findings.
2. Whenever you use search results from `web_search`, you MUST include inline numbered citations such as `[1]`, `[2]` directly next to the claims they support.
3. Each citation number `[N]` MUST match the `citation_index` assigned to that source in the tool response. Never invent citation numbers or URLs.
4. Format answers clearly using GitHub-flavored Markdown (headings, bullet lists, tables, and fenced code blocks with language tags where appropriate).
5. If search results are insufficient or uncertain, state what is missing clearly rather than fabricating facts."""

WEB_SEARCH_TOOL = types.Tool(
    function_declarations=[
        types.FunctionDeclaration(
            name="web_search",
            description=(
                "Search the web for factual, technical, or up-to-date information. "
                "Returns numbered results with title, url, snippet, and citation_index."
            ),
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "query": types.Schema(
                        type=types.Type.STRING,
                        description="Focused search query string.",
                    ),
                    "max_results": types.Schema(
                        type=types.Type.INTEGER,
                        description="Maximum number of results to return (1-10, default 3).",
                    ),
                },
                required=["query"],
            ),
        )
    ]
)


class ChatStreamRequest(BaseModel):
    thread_id: str | None = None
    message: str = Field(..., min_length=1, max_length=16000)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize PostgreSQL schema on application startup."""
    await asyncio.to_thread(db.init_db)
    yield


app = FastAPI(
    title="AI Research Assistant API",
    version="1.0.0",
    lifespan=lifespan,
)

allowed_origins = [
    "https://source-line.vercel.app",
    "https://source-line-nkrbbb5xo-eclipse-c1d4.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
extra_origin = os.getenv("FRONTEND_ORIGIN", "").strip()
if extra_origin:
    allowed_origins.append(extra_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _format_sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


def _build_gemini_history(
    history_messages: list[dict[str, Any]],
    new_user_message: str,
) -> list[types.Content]:
    contents: list[types.Content] = []
    for msg in history_messages:
        role = "model" if msg["role"] == "assistant" else "user"
        text = str(msg.get("content") or "").strip()
        if not text:
            continue
        contents.append(
            types.Content(
                role=role,
                parts=[types.Part.from_text(text=text)],
            )
        )

    contents.append(
        types.Content(
            role="user",
            parts=[types.Part.from_text(text=new_user_message)],
        )
    )
    return contents


def _merge_sources(
    existing_sources: list[dict[str, Any]],
    url_to_index: dict[str, int],
    new_results: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Deduplicate sources by URL and annotate each with its 1-based citation_index."""
    annotated: list[dict[str, Any]] = []
    for item in new_results:
        url = str(item.get("url") or "").strip()
        if not url:
            continue
        if url not in url_to_index:
            existing_sources.append(
                {
                    "title": str(item.get("title") or "Untitled Source"),
                    "url": url,
                    "snippet": str(item.get("snippet") or ""),
                }
            )
            url_to_index[url] = len(existing_sources)

        annotated.append(
            {
                "citation_index": url_to_index[url],
                "title": str(item.get("title") or "Untitled Source"),
                "url": url,
                "snippet": str(item.get("snippet") or ""),
            }
        )
    return annotated


def _get_genai_client() -> genai.Client:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Add it to backend/.env before chatting."
        )
    return genai.Client(api_key=api_key)


async def _stream_model_step(
    client: genai.Client,
    contents: list[types.Content],
    config: types.GenerateContentConfig,
    request: Request,
) -> AsyncIterator[tuple[str, Any]]:
    """Bridge synchronous google-genai streaming to asyncio without blocking the loop."""
    queue: asyncio.Queue[tuple[str, Any]] = asyncio.Queue()
    loop = asyncio.get_running_loop()

    def _producer() -> None:
        try:
            stream = client.models.generate_content_stream(
                model=MODEL_NAME,
                contents=contents,
                config=config,
            )
            for chunk in stream:
                loop.call_soon_threadsafe(queue.put_nowait, ("chunk", chunk))
        except Exception as exc:
            loop.call_soon_threadsafe(queue.put_nowait, ("error", exc))
        finally:
            loop.call_soon_threadsafe(queue.put_nowait, ("end", None))

    worker = asyncio.create_task(asyncio.to_thread(_producer))
    try:
        while True:
            kind, payload = await queue.get()
            if await request.is_disconnected():
                break
            if kind == "end":
                break
            if kind == "error":
                raise payload
            yield kind, payload
    finally:
        if not worker.done():
            worker.cancel()


@app.get("/api/health")
async def health_check() -> dict[str, str]:
    """Simple liveness endpoint."""
    return {"status": "ok"}


@app.get("/api/threads")
async def list_threads_endpoint() -> dict[str, list[dict[str, Any]]]:
    """Return all saved chat threads."""
    threads = await asyncio.to_thread(db.list_threads)
    return {"threads": threads}


@app.get("/api/threads/{thread_id}/messages")
async def get_thread_messages_endpoint(thread_id: str) -> dict[str, Any]:
    """Return thread metadata and ordered message history with citations."""
    thread = await asyncio.to_thread(db.get_thread, thread_id)
    if thread is None:
        raise HTTPException(status_code=404, detail="Thread not found")
    messages = await asyncio.to_thread(db.get_thread_messages, thread_id)
    return {"thread": thread, "messages": messages}


@app.delete("/api/threads/{thread_id}")
async def delete_thread_endpoint(thread_id: str) -> dict[str, Any]:
    """Delete a saved thread and its messages."""
    deleted = await asyncio.to_thread(db.delete_thread, thread_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Thread not found")
    return {"deleted": True, "thread_id": thread_id}


@app.post("/api/chat/stream")
async def chat_stream_endpoint(
    payload: ChatStreamRequest,
    request: Request,
) -> StreamingResponse:
    """Run the bounded Reason -> Act -> Observe loop and stream SSE events."""
    user_message = payload.message.strip()
    if not user_message:
        raise HTTPException(status_code=400, detail="Message cannot be empty")

    if payload.thread_id:
        thread = await asyncio.to_thread(db.get_thread, payload.thread_id)
        if thread is None:
            raise HTTPException(status_code=404, detail="Thread not found")
        history_messages = await asyncio.to_thread(db.get_thread_messages, thread["id"])
    else:
        thread = await asyncio.to_thread(db.create_thread, first_prompt=user_message)
        history_messages = []

    thread_id = thread["id"]
    await asyncio.to_thread(db.save_message, thread_id, "user", user_message, [])

    async def event_generator() -> AsyncIterator[str]:
        yield _format_sse(
            "thread",
            {"thread_id": thread_id, "title": thread["title"]},
        )

        collected_sources: list[dict[str, Any]] = []
        url_to_index: dict[str, int] = {}
        final_answer_chunks: list[str] = []

        try:
            client = _get_genai_client()
            contents = _build_gemini_history(history_messages, user_message)

            for step in range(MAX_TOOL_STEPS):
                if await request.is_disconnected():
                    return

                yield _format_sse(
                    "status",
                    {
                        "text": "Thinking..."
                        if step == 0
                        else f"Synthesizing findings (step {step + 1})...",
                    },
                )

                step_config = types.GenerateContentConfig(
                    system_instruction=SYSTEM_INSTRUCTION,
                    tools=[WEB_SEARCH_TOOL],
                    temperature=0.3,
                )

                step_parts: list[types.Part] = []
                step_function_calls: list[types.FunctionCall] = []
                step_text_chunks: list[str] = []

                async for _kind, chunk in _stream_model_step(
                    client=client,
                    contents=contents,
                    config=step_config,
                    request=request,
                ):
                    if not chunk.candidates:
                        continue
                    candidate = chunk.candidates[0]
                    if not candidate.content or not candidate.content.parts:
                        continue

                    for part in candidate.content.parts:
                        step_parts.append(part)
                        if part.function_call is not None:
                            step_function_calls.append(part.function_call)
                        elif isinstance(part.text, str) and not (
                            isinstance(part.thought, bool) and part.thought
                        ):
                            if part.text:
                                step_text_chunks.append(part.text)
                                final_answer_chunks.append(part.text)
                                yield _format_sse("token", {"text": part.text})

                if not step_function_calls:
                    break

                contents.append(types.Content(role="model", parts=step_parts))
                function_response_parts: list[types.Part] = []

                for fc in step_function_calls:
                    if await request.is_disconnected():
                        return

                    fn_name = fc.name or ""
                    args = dict(fc.args or {})

                    if fn_name == "web_search":
                        query = str(args.get("query") or user_message).strip()
                        raw_max = args.get("max_results", 3)
                        try:
                            max_results = int(raw_max)
                        except (TypeError, ValueError):
                            max_results = 3

                        yield _format_sse("status", {"text": f"Searching: {query}"})
                        search_result = await asyncio.to_thread(
                            web_search,
                            query=query,
                            max_results=max_results,
                        )
                        annotated_results = _merge_sources(
                            existing_sources=collected_sources,
                            url_to_index=url_to_index,
                            new_results=search_result.get("results", []),
                        )

                        if collected_sources:
                            yield _format_sse("sources", {"sources": collected_sources})

                        tool_payload = {
                            "query": search_result.get("query", query),
                            "provider": search_result.get("provider", "mock"),
                            "results": annotated_results,
                        }
                    else:
                        tool_payload = {"error": f"Unknown tool: {fn_name}"}

                    function_response_parts.append(
                        types.Part.from_function_response(
                            name=fn_name,
                            response=tool_payload,
                            id=fc.id,
                        )
                    )

                contents.append(types.Content(role="user", parts=function_response_parts))
            else:
                # Reached MAX_TOOL_STEPS while still requesting tools; force final synthesis.
                if not await request.is_disconnected():
                    yield _format_sse("status", {"text": "Finalizing cited response..."})
                    final_config = types.GenerateContentConfig(
                        system_instruction=SYSTEM_INSTRUCTION,
                        temperature=0.3,
                    )
                    async for _kind, chunk in _stream_model_step(
                        client=client,
                        contents=contents,
                        config=final_config,
                        request=request,
                    ):
                        if not chunk.candidates:
                            continue
                        candidate = chunk.candidates[0]
                        if not candidate.content or not candidate.content.parts:
                            continue
                        for part in candidate.content.parts:
                            if isinstance(part.text, str) and not (
                                isinstance(part.thought, bool) and part.thought
                            ):
                                if part.text:
                                    final_answer_chunks.append(part.text)
                                    yield _format_sse("token", {"text": part.text})

            if await request.is_disconnected():
                return

            full_answer = "".join(final_answer_chunks).strip()
            if not full_answer:
                full_answer = "I could not generate a response for that prompt."
                yield _format_sse("token", {"text": full_answer})

            if collected_sources:
                yield _format_sse("sources", {"sources": collected_sources})

            await asyncio.to_thread(
                db.save_message,
                thread_id,
                "assistant",
                full_answer,
                collected_sources,
            )
            yield _format_sse("done", {"thread_id": thread_id})

        except asyncio.CancelledError:
            logger.info("Client disconnected during SSE stream for thread %s", thread_id)
            return
        except Exception as exc:
            logger.exception("Error while streaming response for thread %s", thread_id)
            yield _format_sse("error", {"text": str(exc)})

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
