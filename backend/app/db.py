from __future__ import annotations
import sqlite3
from contextlib import contextmanager
from app.config import DB_PATH


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=30000")
    return conn


@contextmanager
def db():
    conn = connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS projects (
          id INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          active TEXT NOT NULL DEFAULT '是'
        );
        CREATE TABLE IF NOT EXISTS modules (
          id INTEGER PRIMARY KEY,
          project_id INTEGER NOT NULL,
          name TEXT NOT NULL,
          path TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS changes (
          id INTEGER PRIMARY KEY,
          project_id INTEGER NOT NULL,
          path TEXT NOT NULL,
          digest TEXT NOT NULL,
          state TEXT NOT NULL DEFAULT '待编',
          at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS jobs (
          id INTEGER PRIMARY KEY,
          project_id INTEGER NOT NULL,
          change_id INTEGER,
          kind TEXT NOT NULL,
          state TEXT NOT NULL,
          cache_hit TEXT NOT NULL DEFAULT '否',
          target_key TEXT NOT NULL DEFAULT '',
          round_id TEXT NOT NULL DEFAULT '',
          coord_id INTEGER,
          pass_no INTEGER NOT NULL DEFAULT 0,
          role TEXT NOT NULL DEFAULT '',
          source TEXT NOT NULL DEFAULT '',
          disposition TEXT NOT NULL DEFAULT '',
          fingerprint TEXT NOT NULL DEFAULT '',
          parent_job_id INTEGER,
          at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS cache_entries (
          id INTEGER PRIMARY KEY,
          project_id INTEGER NOT NULL,
          key_digest TEXT NOT NULL,
          artifact_fp TEXT NOT NULL,
          size_kb INTEGER NOT NULL,
          hits INTEGER NOT NULL DEFAULT 0,
          state TEXT NOT NULL DEFAULT '有效',
          round_id TEXT NOT NULL DEFAULT '',
          at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS artifacts (
          id INTEGER PRIMARY KEY,
          project_id INTEGER NOT NULL,
          job_id INTEGER,
          name TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          size_kb INTEGER NOT NULL,
          at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS policy (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          max_entries INTEGER NOT NULL,
          ttl_min INTEGER NOT NULL,
          auto_invalidate TEXT NOT NULL DEFAULT '是',
          freeze TEXT NOT NULL DEFAULT '否',
          parallel_miss_mode TEXT NOT NULL DEFAULT '合流一趟'
        );
        CREATE TABLE IF NOT EXISTS inflight (
          id INTEGER PRIMARY KEY,
          project_id INTEGER NOT NULL,
          kind TEXT NOT NULL,
          target TEXT NOT NULL,
          state TEXT NOT NULL,
          policy_snap TEXT NOT NULL DEFAULT '',
          at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS events (
          id INTEGER PRIMARY KEY,
          project_id INTEGER NOT NULL,
          kind TEXT NOT NULL,
          detail TEXT NOT NULL DEFAULT '',
          round_id TEXT NOT NULL DEFAULT '',
          at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS verify_proj (
          id INTEGER PRIMARY KEY,
          project_id INTEGER NOT NULL,
          kind TEXT NOT NULL,
          projection TEXT NOT NULL,
          at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS miss_coords (
          id INTEGER PRIMARY KEY,
          project_id INTEGER NOT NULL,
          key_digest TEXT NOT NULL,
          round_id TEXT NOT NULL DEFAULT '',
          mode TEXT NOT NULL,
          leader_job_id INTEGER,
          cache_entry_id INTEGER,
          artifact_fp TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT '编译中',
          created_at TEXT NOT NULL,
          closed_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_jobs_key ON jobs(project_id, target_key, state);
        CREATE INDEX IF NOT EXISTS idx_cache_key ON cache_entries(project_id, key_digest, state);
        CREATE INDEX IF NOT EXISTS idx_events_round ON events(project_id, round_id);
        """
    )


def _columns(conn: sqlite3.Connection, table: str) -> set[str]:
    return {r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}


def migrate(conn: sqlite3.Connection) -> None:
    """Add columns introduced after the initial snapshot to older databases."""
    job_cols = _columns(conn, "jobs")
    for name, ddl in (
        ("target_key", "ALTER TABLE jobs ADD COLUMN target_key TEXT NOT NULL DEFAULT ''"),
        ("round_id", "ALTER TABLE jobs ADD COLUMN round_id TEXT NOT NULL DEFAULT ''"),
        ("coord_id", "ALTER TABLE jobs ADD COLUMN coord_id INTEGER"),
        ("pass_no", "ALTER TABLE jobs ADD COLUMN pass_no INTEGER NOT NULL DEFAULT 0"),
        ("role", "ALTER TABLE jobs ADD COLUMN role TEXT NOT NULL DEFAULT ''"),
        ("source", "ALTER TABLE jobs ADD COLUMN source TEXT NOT NULL DEFAULT ''"),
        ("disposition", "ALTER TABLE jobs ADD COLUMN disposition TEXT NOT NULL DEFAULT ''"),
        ("fingerprint", "ALTER TABLE jobs ADD COLUMN fingerprint TEXT NOT NULL DEFAULT ''"),
        ("parent_job_id", "ALTER TABLE jobs ADD COLUMN parent_job_id INTEGER"),
    ):
        if name not in job_cols:
            conn.execute(ddl)
    cache_cols = _columns(conn, "cache_entries")
    if "round_id" not in cache_cols:
        conn.execute("ALTER TABLE cache_entries ADD COLUMN round_id TEXT NOT NULL DEFAULT ''")
    event_cols = _columns(conn, "events")
    if "round_id" not in event_cols:
        conn.execute("ALTER TABLE events ADD COLUMN round_id TEXT NOT NULL DEFAULT ''")
    pol_cols = _columns(conn, "policy")
    if "parallel_miss_mode" not in pol_cols:
        conn.execute(
            "ALTER TABLE policy ADD COLUMN parallel_miss_mode TEXT NOT NULL DEFAULT '合流一趟'"
        )
