"""PostgreSQL persistence layer for threads and messages."""

from __future__ import annotations

import os
import re
from contextlib import contextmanager
from typing import Any, Iterator
from uuid import UUID

import psycopg
from psycopg import conninfo, sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb


def get_database_url() -> str:
    """Return the configured PostgreSQL connection URL."""
    return os.getenv(
        "DATABASE_URL",
        "postgresql://postgres:postgres@localhost:5432/research_assistant",
    )


def _ensure_database_exists(dsn: str) -> None:
    """Create the target PostgreSQL database via the maintenance DB if missing."""
    params = conninfo.conninfo_to_dict(dsn)
    target_db = params.get("dbname")
    if not target_db or target_db == "postgres":
        return

    admin_params = {**params, "dbname": "postgres"}
    admin_dsn = conninfo.make_conninfo(**admin_params)
    with psycopg.connect(admin_dsn, autocommit=True) as admin_conn:
        with admin_conn.cursor() as cur:
            cur.execute("SELECT 1 FROM pg_database WHERE datname = %s;", (target_db,))
            if cur.fetchone() is None:
                cur.execute(
                    sql.SQL("CREATE DATABASE {}").format(sql.Identifier(target_db))
                )


@contextmanager
def get_connection() -> Iterator[psycopg.Connection[dict[str, Any]]]:
    """Yield a PostgreSQL connection configured with dict rows."""
    conn = psycopg.connect(get_database_url(), row_factory=dict_row)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    """Create the target database if missing, then ensure tables exist."""
    dsn = get_database_url()
    try:
        conn_probe = psycopg.connect(dsn)
        conn_probe.close()
    except psycopg.OperationalError as exc:
        if "does not exist" not in str(exc):
            raise
        _ensure_database_exists(dsn)

    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS threads (
                    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
                    title TEXT NOT NULL DEFAULT 'New Thread',
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS messages (
                    id SERIAL PRIMARY KEY,
                    thread_id UUID NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    sources JSONB NOT NULL DEFAULT '[]'::jsonb,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """
            )
            cur.execute(
                """
                CREATE INDEX IF NOT EXISTS idx_messages_thread_id_id
                ON messages (thread_id, id);
                """
            )


def auto_title_from_prompt(prompt: str, max_length: int = 60) -> str:
    """Derive a clean, concise thread title from the first user prompt."""
    cleaned = re.sub(r"\s+", " ", prompt).strip()
    if not cleaned:
        return "New Thread"
    if len(cleaned) <= max_length:
        return cleaned
    truncated = cleaned[: max_length - 1].rsplit(" ", 1)[0].strip()
    if not truncated:
        truncated = cleaned[: max_length - 1].strip()
    return f"{truncated}..."


def _serialize_thread(row: dict[str, Any]) -> dict[str, Any]:
    created_at = row["created_at"]
    return {
        "id": str(row["id"]),
        "title": row["title"],
        "created_at": created_at.isoformat() if hasattr(created_at, "isoformat") else str(created_at),
    }


def _serialize_message(row: dict[str, Any]) -> dict[str, Any]:
    created_at = row["created_at"]
    return {
        "id": row["id"],
        "thread_id": str(row["thread_id"]),
        "role": row["role"],
        "content": row["content"],
        "sources": row["sources"] or [],
        "created_at": created_at.isoformat() if hasattr(created_at, "isoformat") else str(created_at),
    }


def _validate_uuid(thread_id: str) -> UUID:
    return UUID(str(thread_id))


def create_thread(title: str | None = None, first_prompt: str | None = None) -> dict[str, Any]:
    """Create a new thread, optionally auto-titling from the first user prompt."""
    resolved_title = (
        title.strip()
        if title and title.strip()
        else auto_title_from_prompt(first_prompt or "")
    )
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO threads (title)
                VALUES (%s)
                RETURNING id, title, created_at;
                """,
                (resolved_title,),
            )
            row = cur.fetchone()
    assert row is not None
    return _serialize_thread(row)


def get_thread(thread_id: str) -> dict[str, Any] | None:
    """Fetch a single thread by UUID, or None if not found or invalid UUID."""
    try:
        parsed_id = _validate_uuid(thread_id)
    except ValueError:
        return None
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, title, created_at
                FROM threads
                WHERE id = %s;
                """,
                (parsed_id,),
            )
            row = cur.fetchone()
    return _serialize_thread(row) if row else None


def list_threads() -> list[dict[str, Any]]:
    """Return all threads ordered from newest to oldest."""
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, title, created_at
                FROM threads
                ORDER BY created_at DESC;
                """
            )
            rows = cur.fetchall()
    return [_serialize_thread(row) for row in rows]


def update_thread_title(thread_id: str, title: str) -> dict[str, Any] | None:
    """Update the title of an existing thread."""
    parsed_id = _validate_uuid(thread_id)
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE threads
                SET title = %s
                WHERE id = %s
                RETURNING id, title, created_at;
                """,
                (title, parsed_id),
            )
            row = cur.fetchone()
    return _serialize_thread(row) if row else None


def delete_thread(thread_id: str) -> bool:
    """Delete a thread and cascade-delete its messages. Returns True if deleted."""
    try:
        parsed_id = _validate_uuid(thread_id)
    except ValueError:
        return False
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                DELETE FROM threads
                WHERE id = %s
                RETURNING id;
                """,
                (parsed_id,),
            )
            row = cur.fetchone()
    return row is not None


def save_message(
    thread_id: str,
    role: str,
    content: str,
    sources: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Persist a chat message and optional citation sources for a thread."""
    parsed_id = _validate_uuid(thread_id)
    normalized_sources = sources or []
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO messages (thread_id, role, content, sources)
                VALUES (%s, %s, %s, %s)
                RETURNING id, thread_id, role, content, sources, created_at;
                """,
                (parsed_id, role, content, Jsonb(normalized_sources)),
            )
            row = cur.fetchone()
    assert row is not None
    return _serialize_message(row)


def get_thread_messages(thread_id: str) -> list[dict[str, Any]]:
    """Load ordered message history and citation metadata for a thread."""
    parsed_id = _validate_uuid(thread_id)
    with get_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, thread_id, role, content, sources, created_at
                FROM messages
                WHERE thread_id = %s
                ORDER BY id ASC;
                """,
                (parsed_id,),
            )
            rows = cur.fetchall()
    return [_serialize_message(row) for row in rows]
