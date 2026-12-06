"""Agentic search tools with optional Tavily live search and built-in mock fallback."""

from __future__ import annotations

import logging
import os
import re
from typing import Any

import httpx

logger = logging.getLogger(__name__)

TAVILY_SEARCH_URL = "https://api.tavily.com/search"

# Rich built-in knowledge base used automatically when TAVILY_API_KEY is omitted.
MOCK_KNOWLEDGE_BASE: list[dict[str, Any]] = [
    {
        "keywords": {"gemini", "google", "genai", "2.5", "flash", "llm", "multimodal", "ai"},
        "title": "Google Gemini 2.5 Flash & google-genai SDK Overview",
        "url": "https://ai.google.dev/gemini-api/docs/models",
        "snippet": (
            "Gemini 2.5 Flash is Google DeepMind's fast, cost-efficient reasoning model supporting "
            "native tool calling, structured outputs, long context windows, and streaming responses "
            "through the unified google-genai Python SDK."
        ),
    },
    {
        "keywords": {"fastapi", "python", "uvicorn", "sse", "streaming", "api", "backend"},
        "title": "FastAPI StreamingResponse & Server-Sent Events Guide",
        "url": "https://fastapi.tiangolo.com/advanced/custom-response/",
        "snippet": (
            "FastAPI enables real-time token and status streaming via StreamingResponse with "
            "media_type='text/event-stream'. Combined with Uvicorn ASGI workers, clients receive "
            "incremental SSE events with low latency."
        ),
    },
    {
        "keywords": {"postgresql", "postgres", "psycopg", "sql", "jsonb", "database", "uuid"},
        "title": "PostgreSQL JSONB & Psycopg 3 Best Practices",
        "url": "https://www.psycopg.org/psycopg3/docs/basic/adapt.html",
        "snippet": (
            "Psycopg 3 provides native Python-to-PostgreSQL adaptation for UUIDs and JSONB columns "
            "using psycopg.types.json.Jsonb, making it straightforward to store structured citation "
            "metadata alongside relational chat threads."
        ),
    },
    {
        "keywords": {"react", "vite", "typescript", "tailwind", "frontend", "markdown", "ui"},
        "title": "Building Streaming AI Chat Interfaces with React and Tailwind CSS",
        "url": "https://react.dev/reference/react",
        "snippet": (
            "Modern AI chat frontends use fetch with ReadableStream and AbortController to consume "
            "Server-Sent Events incrementally while allowing users to cancel generation mid-stream "
            "without leaving orphan UI state."
        ),
    },
    {
        "keywords": {"perplexity", "rag", "search", "citation", "citations", "agent", "agentic", "research"},
        "title": "Agentic Search Loops: Reason, Act, Observe with Grounded Citations",
        "url": "https://arxiv.org/abs/2210.03629",
        "snippet": (
            "The ReAct (Reason + Act) paradigm interleaves chain-of-thought reasoning with external "
            "tool calls such as web search. Grounding generated claims with numbered inline citations "
            "([1], [2]) improves verifiability and reduces hallucination."
        ),
    },
    {
        "keywords": {"quantum", "qubit", "computing", "error", "correction", "physics"},
        "title": "Advances in Fault-Tolerant Quantum Error Correction",
        "url": "https://quantumai.google/research",
        "snippet": (
            "Logical qubits encoded with surface codes suppress physical gate errors as code distance "
            "scales, marking a key milestone toward practical fault-tolerant quantum computation."
        ),
    },
    {
        "keywords": {"climate", "solar", "renewable", "energy", "battery", "grid", "storage"},
        "title": "Global Grid-Scale Renewable Energy & Battery Storage Trends",
        "url": "https://www.iea.org/topics/renewables",
        "snippet": (
            "Utility-scale solar PV paired with lithium-iron-phosphate (LFP) battery storage has "
            "driven rapid declines in levelized cost of electricity, accelerating grid decarbonization."
        ),
    },
    {
        "keywords": {"python", "async", "asyncio", "typing", "performance", "uv", "pip"},
        "title": "Modern Python Backend Architecture & Concurrency Patterns",
        "url": "https://docs.python.org/3/library/asyncio.html",
        "snippet": (
            "Python applications combine async I/O event loops for network-bound streaming with "
            "bounded thread-pool offloading for blocking database drivers and CPU-bound tasks."
        ),
    },
    {
        "keywords": {"mcp", "model", "context", "protocol", "tools", "claude", "openai", "agents"},
        "title": "Tool-Use Standards and Agent Orchestration Patterns",
        "url": "https://spec.modelcontextprotocol.io/",
        "snippet": (
            "Standardized tool schemas allow language models to invoke external search, database, "
            "and API functions deterministically within bounded multi-step execution loops."
        ),
    },
]


def _tokenize(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", text.lower()))


def _search_mock_kb(query: str, max_results: int) -> list[dict[str, str]]:
    query_tokens = _tokenize(query)
    scored: list[tuple[int, dict[str, Any]]] = []

    for entry in MOCK_KNOWLEDGE_BASE:
        entry_tokens = entry["keywords"] | _tokenize(entry["title"]) | _tokenize(entry["snippet"])
        overlap = len(query_tokens & entry_tokens)
        if overlap > 0:
            scored.append((overlap, entry))

    scored.sort(key=lambda item: item[0], reverse=True)
    results = [
        {
            "title": item[1]["title"],
            "url": item[1]["url"],
            "snippet": item[1]["snippet"],
        }
        for item in scored[:max_results]
    ]

    if not results:
        cleaned_query = " ".join(query.split()) or "general research"
        slug = re.sub(r"[^a-z0-9]+", "-", cleaned_query.lower()).strip("-") or "topic"
        results = [
            {
                "title": f"Research Overview: {cleaned_query}",
                "url": f"https://en.wikipedia.org/wiki/{slug}",
                "snippet": (
                    f"Mock knowledge-base summary for '{cleaned_query}'. "
                    "Configure TAVILY_API_KEY in backend/.env to enable live web search results."
                ),
            },
            {
                "title": f"Technical Reference & Background on {cleaned_query}",
                "url": f"https://scholar.google.com/scholar?q={slug}",
                "snippet": (
                    f"Reference synthesis covering core concepts, trade-offs, and practical "
                    f"considerations related to {cleaned_query}."
                ),
            },
        ][:max_results]

    return results


def _search_tavily(query: str, max_results: int, api_key: str) -> list[dict[str, str]]:
    payload = {
        "api_key": api_key,
        "query": query,
        "max_results": max_results,
        "search_depth": "basic",
        "include_answer": False,
    }
    with httpx.Client(timeout=15.0) as client:
        response = client.post(TAVILY_SEARCH_URL, json=payload)
        response.raise_for_status()
        data = response.json()

    raw_results = data.get("results", [])
    structured: list[dict[str, str]] = []
    for item in raw_results[:max_results]:
        title = str(item.get("title") or "Untitled Source").strip()
        url = str(item.get("url") or "").strip()
        snippet = str(item.get("content") or item.get("snippet") or "").strip()
        if url:
            structured.append(
                {
                    "title": title,
                    "url": url,
                    "snippet": snippet,
                }
            )
    return structured


def web_search(query: str, max_results: int = 3) -> dict[str, Any]:
    """Search the web for up-to-date facts and references.

    Uses Tavily live search when TAVILY_API_KEY is configured in the environment,
    and automatically falls back to a built-in mock knowledge base otherwise.

    Args:
        query: The focused search query string.
        max_results: Maximum number of search results to return (1-10).

    Returns:
        A dict containing `query`, `provider`, and `results` (`title`, `url`, `snippet`).
    """
    clamped_max = max(1, min(int(max_results), 10))
    tavily_key = os.getenv("TAVILY_API_KEY", "").strip()

    if tavily_key:
        try:
            results = _search_tavily(query=query, max_results=clamped_max, api_key=tavily_key)
            return {
                "query": query,
                "provider": "tavily",
                "results": results,
            }
        except Exception as exc:
            logger.warning("Tavily search failed (%s); falling back to mock KB.", exc)
            return {
                "query": query,
                "provider": "mock_fallback",
                "results": _search_mock_kb(query=query, max_results=clamped_max),
            }

    return {
        "query": query,
        "provider": "mock",
        "results": _search_mock_kb(query=query, max_results=clamped_max),
    }
