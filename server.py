#!/usr/bin/env python3
"""Outlier Lab: local triage UI for the content scout.

Only videos that pass the outlier gate (outlier_filter.py) enter the board.
Sources: the watchlist sweep, and topic search for channels you don't track
yet (discover.py). Off-watchlist channels that keep producing outliers are
suggested for the watchlist.

Run:  /usr/bin/python3 server.py      then open http://localhost:8765
Data: data/scout.db (SQLite, gitignored).
"""
import html
import json
import os
import re
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date, datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from outlier_lab import competitors, discover, instagram, my_channel, repackaging, youtube_auth
from outlier_lab import outlier_filter as of

ROOT = Path(__file__).resolve().parent
# Env overrides exist for testing (e.g. a 90-day run into a throwaway db)
DB_PATH = Path(os.environ.get("SCOUT_DB", ROOT / "data" / "scout.db"))
IG_COVERS = DB_PATH.parent / "ig-covers"  # reel cover images, saved because Meta's links expire
PACK_THUMBS = DB_PATH.parent / "my-thumbs"  # every version of your thumbnails, so the old one can be shown after a change
STATIC = ROOT / "static"
HTML = STATIC / "html"           # the pages; shared parts in html/elements/
INDEX = HTML / "index.html"   # "/": forwards old one-page links (/#ideas …) to their page
# One HTML file per sidebar section (static/html/). Pages pull shared markup from static/html/elements/ with
# <!--#include name--> (sidebar, header pieces, overlays, shared scripts), filled in as they're served.
PAGES = {"/dashboard": "dashboard", "/channel": "channel", "/competitors": "competitors",
         "/ideas": "ideas", "/packaging": "packaging"}
INCLUDE = re.compile(r"<!--#include ([\w-]+)-->")


def page_html(name):
    text = (HTML / f"{name}.html").read_text(encoding="utf-8")
    return INCLUDE.sub(lambda m: (HTML / "elements" / f"{m.group(1)}.html").read_text(encoding="utf-8").rstrip("\n"), text)
# Page assets the browser may fetch: /css/*.css and /js/**/*.js under static/
ASSET_TYPES = {".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8"}
PORT = int(os.environ.get("SCOUT_PORT", 8765))
LOOKBACK_DAYS = int(os.environ.get("SCOUT_LOOKBACK_DAYS", 90))
# Daily automatic scout, e.g. SCOUT_DAILY_AT=06:00 (local time below). Off when unset,
# so a copy running on the Mac doesn't scout alongside the server.
DAILY_SCOUT_AT = os.environ.get("SCOUT_DAILY_AT", "")
LOCAL_TZ = timezone(timedelta(hours=float(os.environ.get("SCOUT_TZ_HOURS", 7))))  # Bangkok, no DST
# 127.0.0.1 keeps it private to this machine; on the server Tailscale forwards HTTPS to it
HOST = os.environ.get("SCOUT_HOST", "127.0.0.1")
STATUSES = ("New", "Promoted", "Parked", "Killed")
GROUPS = ("Direct", "Adjacent", "Global")
LANGS = ("TH", "EN")
SCOUT_SCOPES = ("channels", "keywords", "formats")  # any mix can be scouted in one run
OUTDATED_DAYS = 365  # matches OUTDATED_DAYS in static/js/core.js
# An off-watchlist channel is suggested after this many outliers,
# or one outlier at least this many times its pass bar
SUGGEST_MIN_HITS = 2
SUGGEST_STRONG_RATIO = 2.0

# Starter watchlist and searches for a fresh database. Replace them in the board's
# Sources drawer (they're only inserted when the database is first created).
SEED_CHANNELS = [
    ("UCoOae5nYA7VqaXzerajD0lg", "Ali Abdaal", "Direct"),
    ("UCG-KntY7aVnIGXYEBQvmBAQ", "Thomas Frank", "Direct"),
    ("UCJ24N4O0bP7LGLBDvye7oCA", "Matt D'Avella", "Adjacent"),
]
# Draft keywords, to be edited in the board's Keywords panel
SEED_KEYWORDS = [
    ("how to be consistent", "EN", "Discipline"),
    ("self improvement", "EN", "Self-growth"),
    ("productivity system", "EN", "Productivity"),
    ("how to learn faster", "EN", "Learning"),
    ("personal finance for beginners", "EN", "Money"),
]
# Title formats that travel across niches ("How I manage time…" → "How I manage money…").
# Searched without a topic, so results come from any niche.
SEED_FORMATS = [
    ("how I manage", "EN"),
    ("I tried for 30 days", "EN"),
    ("things I wish I knew", "EN"),
    ("stop doing this", "EN"),
]
KINDS = ("topic", "format")
SOURCE_FOR_KIND = {"topic": "Search", "format": "Format"}

SCHEMA = """
CREATE TABLE IF NOT EXISTS packaging_changes (
    id INTEGER PRIMARY KEY,
    video_id TEXT NOT NULL,
    what TEXT NOT NULL,          -- title / thumbnail / both
    since TEXT NOT NULL,         -- first day that may already be mixed: days before it are "before"
    changed_on TEXT NOT NULL,    -- last day that may be mixed: days after it are "after"
    old_title TEXT, new_title TEXT, old_thumb TEXT, new_thumb TEXT,
    source TEXT NOT NULL         -- auto (noticed by a refresh) / manual
);
CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY,
    title TEXT,
    grp TEXT DEFAULT 'Direct',
    subscribers INTEGER,
    median_views REAL,
    baseline_videos INTEGER,
    min_score REAL,
    active INTEGER DEFAULT 1,
    last_checked TEXT
);
CREATE TABLE IF NOT EXISTS signals (
    video_id TEXT PRIMARY KEY,
    channel_id TEXT,
    title TEXT,
    url TEXT,
    published TEXT,
    views INTEGER,
    score REAL,
    min_score REAL,
    median_views REAL,
    seconds INTEGER,
    status TEXT DEFAULT 'New',
    found TEXT,
    updated TEXT
);
CREATE TABLE IF NOT EXISTS keywords (
    id INTEGER PRIMARY KEY,
    term TEXT UNIQUE,
    lang TEXT DEFAULT 'TH',
    pillar TEXT DEFAULT '',
    active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS forgotten (
    video_id TEXT PRIMARY KEY,
    killed_at TEXT
);
CREATE TABLE IF NOT EXISTS kv (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated TEXT
);
CREATE TABLE IF NOT EXISTS discovered (
    id TEXT PRIMARY KEY,
    title TEXT,
    subscribers INTEGER,
    median_views REAL,
    baseline_videos INTEGER,
    min_score REAL,
    last_checked TEXT,
    dismissed INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ig_accounts (
    username TEXT PRIMARY KEY,
    name TEXT,
    followers INTEGER,
    median_views REAL,
    baseline_reels INTEGER,
    active INTEGER DEFAULT 1,
    last_checked TEXT,
    error TEXT
);
CREATE TABLE IF NOT EXISTS ig_reels (
    id TEXT PRIMARY KEY,
    username TEXT,
    caption TEXT,
    url TEXT,
    published_at TEXT,
    views INTEGER,
    likes INTEGER,
    comments INTEGER,
    score REAL,
    median_views REAL,
    followers INTEGER,
    status TEXT DEFAULT 'New',
    found TEXT,
    updated TEXT,
    killed_at TEXT
);
"""
# Columns added after the first version; added to existing databases on start
SIGNAL_COLUMNS = {
    "source": "TEXT DEFAULT 'Watchlist'",
    "keyword": "TEXT",
    "channel_title": "TEXT",
    "subscribers": "INTEGER",
    "published_at": "TEXT",  # exact publish time, for views per hour
    "killed_at": "TEXT",     # when it was killed; killed cards expire KILL_EXPIRY_DAYS later
}
KILL_EXPIRY_DAYS = 30

scout_state = {"running": False, "last_run": None, "message": "", "error": None, "units": 0, "progress": None}
write_lock = threading.Lock()


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with db() as conn:
        conn.executescript(SCHEMA)
        have = {r["name"] for r in conn.execute("PRAGMA table_info(signals)")}
        for col, decl in SIGNAL_COLUMNS.items():
            if col not in have:
                conn.execute(f"ALTER TABLE signals ADD COLUMN {col} {decl}")
        if not conn.execute("SELECT 1 FROM channels LIMIT 1").fetchone():
            conn.executemany("INSERT INTO channels (id, title, grp) VALUES (?, ?, ?)", SEED_CHANNELS)
        if not conn.execute("SELECT 1 FROM keywords LIMIT 1").fetchone():
            conn.executemany("INSERT INTO keywords (term, lang, pillar) VALUES (?, ?, ?)", SEED_KEYWORDS)
        # Format patterns arrived later: add the column, and seed formats only that first time
        if "kind" not in {r["name"] for r in conn.execute("PRAGMA table_info(keywords)")}:
            conn.execute("ALTER TABLE keywords ADD COLUMN kind TEXT DEFAULT 'topic'")
            conn.executemany("INSERT OR IGNORE INTO keywords (term, lang, pillar, kind) VALUES (?, ?, '', 'format')",
                             SEED_FORMATS)


def api_error(e):
    if isinstance(e, urllib.error.HTTPError):
        try:
            return json.load(e)["error"]["message"]
        except Exception:
            return f"YouTube API error {e.code}"
    return str(e)


# --- scout run -------------------------------------------------------------

def save_signal(conn, v, r, source, stamp):
    """Insert a passed video; on re-finds refresh numbers but keep status and source.
    Expired kills (in `forgotten`) are never re-added by scouts. Returns 1 if the video
    is new to the board."""
    if conn.execute("SELECT 1 FROM forgotten WHERE video_id=?", (v["id"],)).fetchone():
        return 0
    is_new = not conn.execute("SELECT 1 FROM signals WHERE video_id=?", (v["id"],)).fetchone()
    conn.execute(
        "INSERT INTO signals (video_id, channel_id, title, url, published, views, score, min_score,"
        " median_views, seconds, found, updated, source, keyword, channel_title, subscribers, published_at)"
        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        " ON CONFLICT(video_id) DO UPDATE SET views=excluded.views, score=excluded.score,"
        " median_views=excluded.median_views, subscribers=excluded.subscribers, updated=excluded.updated,"
        " published_at=excluded.published_at",
        (v["id"], r["channel_id"], v["title"], v["url"], v["published"], v["views"], v["score"],
         r["min_score"], v.get("baseline") or r["median_views"], v["seconds"], stamp, stamp, source, v.get("keyword"),
         r["channel"], r["subscribers"], v["published_at"]))
    return int(is_new)


def sweep_watchlist(key, progress):
    with db() as conn:
        channels = conn.execute("SELECT id, title FROM channels WHERE active = 1").fetchall()
    added = 0
    for i, ch in enumerate(channels, 1):
        progress(f"Scanning {ch['title'] or ch['id']} ({i}/{len(channels)})", (i - 1) / len(channels))
        r = of.score_channel(ch["id"], key, LOOKBACK_DAYS)
        stamp = now_iso()
        with write_lock, db() as conn:
            conn.execute(
                "UPDATE channels SET title=?, subscribers=?, median_views=?, baseline_videos=?,"
                " min_score=?, last_checked=? WHERE id=?",
                (r["channel"], r["subscribers"], r["median_views"], r["baseline_videos"],
                 r["min_score"], stamp, ch["id"]))
            for v in r["passed"]:
                added += save_signal(conn, v, r, "Watchlist", stamp)
    return len(channels), added


def search_keywords(key, progress, kind):
    """kind 'topic' (cards tagged Search) or 'format' (cards tagged Format).
    Returns (keywords searched, new cards, funnel stats from discover.find_candidates)."""
    with db() as conn:
        keywords = [(k["term"], k["lang"]) for k in conn.execute(
            "SELECT term, lang FROM keywords WHERE active = 1 AND kind = ?", (kind,))]
        watched = {r["id"] for r in conn.execute("SELECT id FROM channels")}
    stats = {}
    if not keywords:
        return 0, 0, stats
    candidates = discover.find_candidates(keywords, key, LOOKBACK_DAYS, watched, progress, stats)
    added = 0
    for r, v in discover.gate_candidates(candidates, key, LOOKBACK_DAYS, progress):
        stamp = now_iso()
        with write_lock, db() as conn:
            conn.execute(
                "INSERT INTO discovered (id, title, subscribers, median_views, baseline_videos, min_score, last_checked)"
                " VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,"
                " subscribers=excluded.subscribers, median_views=excluded.median_views,"
                " baseline_videos=excluded.baseline_videos, min_score=excluded.min_score,"
                " last_checked=excluded.last_checked",
                (r["channel_id"], r["channel"], r["subscribers"], r["median_views"],
                 r["baseline_videos"], r["min_score"], stamp))
            if v:
                added += save_signal(conn, v, r, SOURCE_FOR_KIND[kind], stamp)
    return len(keywords), added, stats


def funnel(stats):
    """' (300 results → 120 judged → 18 checked)' for the run summary, so 0 new is explainable."""
    return f" ({stats['results']} results → {stats['judged']} judged → {stats['checked']} checked)" if stats else ""


class JobCancelled(BaseException):
    """Raised at the next progress step after Stop is pressed. A BaseException so the
    per-section `except Exception` handlers (e.g. in my_channel.build) don't swallow it."""


def progress_reporter(start=0.0, span=1.0):
    """Progress callback for one phase of a job: a phase's own 0..1 is mapped onto the
    job's overall bar between start and start + span. Every job reports progress before
    each channel/keyword/section, which is also where a Stop takes effect."""
    def report(msg, frac=None):
        if scout_state.get("cancel"):
            raise JobCancelled()
        update = {"message": msg}
        if frac is not None:
            update["progress"] = round(min(1.0, start + span * frac), 4)
        scout_state.update(update)
    return report


# Rough relative cost of one unit of work in each scout phase, for the progress bar:
# a keyword (a search plus baseline checks on what it finds) takes far longer than a channel
PHASE_WEIGHT = {"channels": 1, "topic": 4, "format": 4}


def scout_thread(scopes):
    """scope: 'all', 'channels' (watchlist sweep), 'keywords' (topic search) or 'formats'."""
    of.QUOTA["units"] = 0
    with db() as conn:
        counts = {"channels": conn.execute("SELECT COUNT(*) FROM channels WHERE active = 1").fetchone()[0]}
        for kind in KINDS:
            counts[kind] = conn.execute("SELECT COUNT(*) FROM keywords WHERE active = 1 AND kind = ?",
                                        (kind,)).fetchone()[0]
    phases = [p for p, on in (("channels", "channels" in scopes), ("topic", "keywords" in scopes),
                              ("format", "formats" in scopes)) if on]
    weights = {p: counts[p] * PHASE_WEIGHT[p] for p in phases}
    total = sum(weights.values()) or 1
    spans, start = {}, 0.0
    for p in phases:
        spans[p] = progress_reporter(start, weights[p] / total)
        start += weights[p] / total
    try:
        key = of.load_key()
        parts = []
        if "channels" in spans:
            n_ch, from_watch = sweep_watchlist(key, spans["channels"])
            parts.append(f"{n_ch} channels scanned, {from_watch} new")
        if "topic" in spans:
            n_kw, from_search, st = search_keywords(key, spans["topic"], "topic")
            parts.append(f"{n_kw} topics searched, {from_search} new{funnel(st)}")
        if "format" in spans:
            n_fm, from_format, st = search_keywords(key, spans["format"], "format")
            parts.append(f"{n_fm} formats searched, {from_format} new{funnel(st)}")
        scout_state.update(progress=1.0)
        scout_state.update(error=None, message=" · ".join(parts))
    except JobCancelled:
        scout_state.update(error=None, message="Stopped. Outliers found before the stop are kept")
    except Exception as e:
        scout_state.update(error=api_error(e), message="Scout failed")
    finally:
        scout_state.update(running=False, last_run=now_iso(), units=of.QUOTA["units"])


def daily_scheduler():
    """Run one full scout a day at DAILY_SCOUT_AT. The day it last ran is kept in kv, so a
    restart doesn't scout twice; if the server was down at that time it scouts once it's back."""
    hh, mm = map(int, DAILY_SCOUT_AT.split(":"))
    while True:
        now = datetime.now(LOCAL_TZ)
        today = now.date().isoformat()
        with db() as conn:
            row = conn.execute("SELECT value FROM kv WHERE key='daily_scout'").fetchone()
        if (now.hour, now.minute) >= (hh, mm) and (not row or row[0] != today) and not scout_state["running"]:
            with write_lock, db() as conn:
                conn.execute("INSERT INTO kv (key, value, updated) VALUES ('daily_scout', ?, ?)"
                             " ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated=excluded.updated",
                             (today, now_iso()))
            print(f"Daily scout starting ({today})", flush=True)
            scout_state.update(running=True, error=None, progress=0, cancel=False, message="Daily scout: starting…")
            scout_thread(set(SCOUT_SCOPES))
            print(f"Daily scout done: {scout_state['error'] or scout_state['message']}", flush=True)
        time.sleep(60)


# --- Instagram ---------------------------------------------------------------
# Kept in its own tables (ig_accounts, ig_reels) so YouTube's cards, bars and pages never see it.

def in_parallel(fn, items, progress, label):
    """Yields (item, result, error) as each finishes, four at a time. A Stop drops what hasn't started."""
    pool = ThreadPoolExecutor(4)
    try:
        jobs = {pool.submit(fn, item): item for item in items}
        for i, job in enumerate(as_completed(jobs), 1):
            try:
                result, error = job.result(), None
            except (instagram.MetaError, OSError) as e:
                result, error = None, e
            yield jobs[job], result, error
            progress(f"{label} ({i}/{len(jobs)})", i / len(jobs))
    finally:
        pool.shutdown(wait=False, cancel_futures=True)


def save_cover(reel):
    f = IG_COVERS / f"{reel['id']}.jpg"
    if f.exists() or not reel["thumbnail"] or not reel["id"].isdigit():
        return
    try:
        data = instagram.picture(reel["thumbnail"])
    except OSError:
        return  # a card without a picture is still a card; the next scout tries again
    if data:
        IG_COVERS.mkdir(parents=True, exist_ok=True)
        f.write_bytes(data)


def save_reel(conn, r, account, stamp):
    """Adds a reel that passes the bar. One already on the board gets fresh numbers, whatever its
    score is now. Returns 1 if it's new."""
    known = conn.execute("SELECT 1 FROM ig_reels WHERE id=?", (r["id"],)).fetchone()
    if known:
        conn.execute("UPDATE ig_reels SET views=?, likes=?, comments=?, score=?, median_views=?, followers=?, updated=?"
                     " WHERE id=?", (r["views"], r["likes"], r["comments"], r["score"], r["median_views"],
                                     account["followers"], stamp, r["id"]))
        return 0
    if r["score"] < instagram.PASS_BAR or conn.execute("SELECT 1 FROM forgotten WHERE video_id=?", (r["id"],)).fetchone():
        return 0
    conn.execute("INSERT INTO ig_reels (id, username, caption, url, published_at, views, likes, comments, score,"
                 " median_views, followers, found, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                 (r["id"], account["username"], r["caption"], r["url"], r["published_at"], r["views"], r["likes"],
                  r["comments"], r["score"], r["median_views"], account["followers"], stamp, stamp))
    return 1


def scout_instagram(progress):
    """Reads every active creator's latest posts and keeps the reels that beat their usual views."""
    with db() as conn:
        names = [r[0] for r in conn.execute("SELECT username FROM ig_accounts WHERE active = 1")]
    if not names:
        raise instagram.MetaError("Add Instagram creators in Sources first")
    progress("Instagram: connecting…")
    me = instagram.my_id()
    added, failed, scanned = 0, [], 0
    for name, account, error in in_parallel(lambda n: instagram.scan(n, me), names, progress, "Instagram: reading creators"):
        stamp = now_iso()
        if error:
            if getattr(error, "code", None) in instagram.RATE_LIMITS:
                raise error  # every later lookup would fail too
            failed.append(name)
            with write_lock, db() as conn:
                conn.execute("UPDATE ig_accounts SET error=? WHERE username=?", (str(error), name))
            continue
        scanned += 1
        with write_lock, db() as conn:
            conn.execute("UPDATE ig_accounts SET name=?, followers=?, median_views=?, baseline_reels=?, last_checked=?,"
                         " error=NULL WHERE username=?",
                         (account["name"], account["followers"], account["median_views"], account["baseline_reels"],
                          stamp, name))
            added += sum(save_reel(conn, r, account, stamp) for r in account["reels"])
            on_board = {r[0] for r in conn.execute("SELECT id FROM ig_reels WHERE username=?", (name,))}
        with ThreadPoolExecutor(6) as pool:
            list(pool.map(save_cover, [r for r in account["reels"] if r["id"] in on_board]))
    if not scanned:
        raise instagram.MetaError("Couldn't read any creator. See Sources for the reason")
    message = (f"Instagram: {scanned} creator{'s' if scanned != 1 else ''} read, {added} new"
               + (f", couldn't read {', '.join('@' + n for n in failed)}" if failed else ""))
    with write_lock, db() as conn:
        conn.execute("INSERT INTO kv (key, value, updated) VALUES ('ig_scout', ?, ?) ON CONFLICT(key) DO UPDATE"
                     " SET value=excluded.value, updated=excluded.updated", (message, now_iso()))
    return message


def add_instagram_accounts(text):
    """Checks each name with Meta before adding it, so typos and personal accounts are caught here."""
    names = instagram.usernames_from(text)
    if not names:
        raise ValueError("Type an Instagram username")
    if len(names) > 30:
        raise ValueError("Add up to 30 at a time")
    me = instagram.my_id()
    added, problems = [], []
    for name, found, error in in_parallel(lambda n: instagram.lookup(n, 1, me), names, lambda *a: None, ""):
        if error:
            if str(error) not in problems:  # a request limit hits every name the same way
                problems.append(str(error))
            continue
        added.append(name)
        with write_lock, db() as conn:
            conn.execute("INSERT INTO ig_accounts (username, name, followers) VALUES (?, ?, ?) ON CONFLICT(username)"
                         " DO UPDATE SET active=1, error=NULL, name=excluded.name, followers=excluded.followers",
                         (name, found.get("name") or "", found.get("followers_count")))
    if not added:
        raise ValueError(". ".join(problems))
    return {"message": f"Added {', '.join('@' + n for n in sorted(added))}", "problems": problems}


def expire_reels():
    """The same housekeeping as YouTube cards: New ones past OUTDATED_DAYS are killed, and killed ones
    disappear KILL_EXPIRY_DAYS later (cover included) without coming back."""
    with write_lock, db() as conn:
        conn.execute("UPDATE ig_reels SET status='Killed', killed_at=? WHERE status='New'"
                     f" AND julianday('now') - julianday(published_at) > {OUTDATED_DAYS}", (now_iso(),))
        gone = conn.execute("SELECT id, killed_at FROM ig_reels WHERE status='Killed'"
                            f" AND julianday('now') - julianday(killed_at) > {KILL_EXPIRY_DAYS}").fetchall()
        conn.executemany("INSERT OR IGNORE INTO forgotten (video_id, killed_at) VALUES (?, ?)", [tuple(r) for r in gone])
        conn.executemany("DELETE FROM ig_reels WHERE id=?", [(r["id"],) for r in gone])
    for r in gone:
        if r["id"].isdigit():
            (IG_COVERS / f"{r['id']}.jpg").unlink(missing_ok=True)


def instagram_state():
    expire_reels()
    with db() as conn:
        last = conn.execute("SELECT value, updated FROM kv WHERE key='ig_scout'").fetchone()
        return {"accounts": [dict(r) for r in conn.execute("SELECT * FROM ig_accounts ORDER BY username")],
                "reels": [dict(r) for r in conn.execute("SELECT * FROM ig_reels ORDER BY score DESC")],
                "bar": instagram.PASS_BAR, "days": instagram.CANDIDATE_DAYS,
                "last_run": last["updated"] if last else None, "message": last["value"] if last else ""}


# --- pasted videos -----------------------------------------------------------

def video_id_from(text):
    """watch?v=, youtu.be/, /shorts/, /live/ links, or a bare 11-character ID."""
    text = text.strip()
    m = (re.search(r"[?&]v=([\w-]{11})", text)
         or re.search(r"(?:youtu\.be/|/shorts/|/live/|/embed/)([\w-]{11})", text)
         or re.fullmatch(r"([\w-]{11})", text))
    if not m:
        raise ValueError("Paste a YouTube video link")
    return m.group(1)


def add_playlist(list_id, key, progress=lambda msg, frac=None: None):
    """Import every long-form video in a public or unlisted playlist as Manual cards.
    Costs ~1 unit per 50 videos plus one baseline check per distinct channel."""
    found = of.get("playlists", key, part="snippet", id=list_id).get("items", [])
    if not found:
        raise ValueError("Can't read that playlist. If it's private, set it to Unlisted and try again")
    name = found[0]["snippet"]["title"]
    ids, token = [], None
    while True:
        params = {"part": "contentDetails", "playlistId": list_id, "maxResults": 50}
        if token:
            params["pageToken"] = token
        page = of.get("playlistItems", key, **params)
        ids += [i["contentDetails"]["videoId"] for i in page["items"]]
        token = page.get("nextPageToken")
        if not token:
            break
    with db() as conn:
        have = {r[0] for r in conn.execute("SELECT video_id FROM signals")}
    videos = discover.video_details([i for i in ids if i not in have], key)
    longform = [v for v in videos if v["seconds"] > of.SHORTS_MAX_SECONDS]
    by_channel = {}
    for v in longform:
        by_channel.setdefault(v["channel_id"], []).append(v)
    added = below = 0
    for i, (ch, group) in enumerate(by_channel.items(), 1):
        progress(f"Importing “{name}”: channel baseline {i}/{len(by_channel)}", (i - 1) / len(by_channel))
        r = of.score_channel(ch, key, LOOKBACK_DAYS, extra=group)
        for v in r["extra"]:
            if not v["baseline"]:
                continue  # no earlier long-form videos to compare against
            v["keyword"] = name  # shown on the card as "From playlist · <name>"
            with write_lock, db() as conn:
                save_signal(conn, v, r, "Manual", now_iso())
            added += 1
            below += v["score"] < r["min_score"]
    skipped = len(ids) - added
    return (f"Imported {added} videos from “{name}” ({below} below the bar)"
            + (f", skipped {skipped} (Shorts, unavailable or already on the board)" if skipped else ""))


def rescore_all(progress):
    """Re-score every card with fresh views and the current formula (after a formula
    change). Untriaged non-Manual cards that no longer pass are dropped."""
    key = of.load_key()
    with db() as conn:
        ids = [r[0] for r in conn.execute("SELECT video_id FROM signals")]
    by_channel = {}
    for v in discover.video_details(ids, key):
        by_channel.setdefault(v["channel_id"], []).append(v)
    for i, (ch, group) in enumerate(by_channel.items(), 1):
        progress(f"Rescoring: channel {i}/{len(by_channel)}", (i - 1) / len(by_channel))
        r = of.score_channel(ch, key, LOOKBACK_DAYS, extra=group)
        with write_lock, db() as conn:
            for v in r["extra"]:
                if v["baseline"]:
                    conn.execute("UPDATE signals SET views=?, score=?, median_views=?, min_score=?,"
                                 " subscribers=?, updated=? WHERE video_id=?",
                                 (v["views"], v["score"], v["baseline"], r["min_score"], r["subscribers"],
                                  now_iso(), v["id"]))
    with write_lock, db() as conn:
        dropped = conn.execute("DELETE FROM signals WHERE status = 'New' AND score < min_score"
                               " AND source != 'Manual'").rowcount
    return f"Rescored {len(ids)} cards across {len(by_channel)} channels, dropped {dropped} that no longer pass"


def refresh_my_channel(progress, sections=my_channel.SECTIONS):
    """Refresh some or all My channel sections, merged into the saved copy."""
    with db() as conn:
        row = conn.execute("SELECT value FROM kv WHERE key='my_channel'").fetchone()
        reach = conn.execute("SELECT value FROM kv WHERE key='reach_days'").fetchone()
    reach = json.loads(reach[0]) if reach else {}  # CTR days already downloaded
    before = {day: d["created"] for day, d in reach.items()}
    try:
        data = my_channel.build(of.load_key(), progress, sections, json.loads(row[0]) if row else None, reach)
    finally:  # also after a Stop, so the next refresh carries on from there
        if {day: d["created"] for day, d in reach.items()} != before:
            with write_lock, db() as conn:
                conn.execute("INSERT INTO kv (key, value, updated) VALUES ('reach_days', ?, ?)"
                             " ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated=excluded.updated",
                             (json.dumps(reach), now_iso()))
    with write_lock, db() as conn:
        conn.execute("INSERT INTO kv (key, value, updated) VALUES ('my_channel', ?, ?)"
                     " ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated=excluded.updated",
                     (json.dumps(data, ensure_ascii=False), now_iso()))
    noticed = ""
    if "videos" in sections and "videos" not in data["errors"]:
        progress("My channel: checking titles and thumbnails", 0.99)
        try:
            n = log_packaging_changes(data["videos"])
            noticed = f". Noticed {n} repackaged video{'s' if n > 1 else ''}" if n else ""
        except Exception as e:  # the refresh itself is already saved
            print("Couldn't check for new titles and thumbnails:", e, flush=True)
    failed = [n for n in sections if n in data["errors"]]
    what = "everything" if len(sections) == len(my_channel.SECTIONS) else ", ".join(n.replace("_", " ") for n in sections)
    return f"My channel: refreshed {what}" + (f" ({', '.join(failed)} unavailable)" if failed else "") + noticed


# --- repackaging: your title and thumbnail changes, and whether they worked ---

def log_packaging_changes(videos):
    """Compare titles and thumbnails with the last saved copy and log what's new. Returns how many.
    The first run only saves the copy."""
    with db() as conn:
        row = conn.execute("SELECT value FROM kv WHERE key='packaging_seen'").fetchone()
    last = json.loads(row[0]) if row else {"day": None, "videos": {}}
    day = repackaging.today()
    now = repackaging.snapshot(videos, PACK_THUMBS, last["videos"])
    changes = repackaging.find_changes(last["videos"], now)
    with write_lock, db() as conn:
        for c in changes:
            # Already logged since the last look (by hand, or title first and thumbnail next): complete that entry
            same = conn.execute("SELECT * FROM packaging_changes WHERE video_id=? AND changed_on>=? ORDER BY id DESC",
                                (c["video_id"], last["day"])).fetchone()
            if same:
                # By hand you choose what changed; two automatic finds add up to "both"
                what = same["what"] if same["source"] == "manual" or same["what"] == c["what"] else "both"
                conn.execute("UPDATE packaging_changes SET what=?, old_title=COALESCE(old_title, ?), new_title=?,"
                             " old_thumb=COALESCE(old_thumb, ?), new_thumb=?, changed_on=? WHERE id=?",
                             (what, c["old_title"], c["new_title"], c["old_thumb"], c["new_thumb"],
                              same["changed_on"] if same["source"] == "manual" else day, same["id"]))
            else:
                conn.execute("INSERT INTO packaging_changes (video_id, what, since, changed_on, old_title, new_title,"
                             " old_thumb, new_thumb, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'auto')",
                             (c["video_id"], c["what"], last["day"], day, c["old_title"], c["new_title"],
                              c["old_thumb"], c["new_thumb"]))
        seen = {"day": day, "started": last.get("started") or day, "videos": {**last["videos"], **now}}
        conn.execute("INSERT INTO kv (key, value, updated) VALUES ('packaging_seen', ?, ?)"
                     " ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated=excluded.updated",
                     (json.dumps(seen, ensure_ascii=False), now_iso()))
    return len(changes)


def packaging_state():
    """Everything the Repackaging page shows: each change with its verdict, and which videos could be judged now."""
    with db() as conn:
        kv = {k: json.loads(v) for k, v in conn.execute(
            "SELECT key, value FROM kv WHERE key IN ('my_channel', 'reach_days', 'packaging_seen')")}
        changes = [dict(r) for r in conn.execute("SELECT * FROM packaging_changes ORDER BY changed_on DESC, id DESC")]
    reach, seen = kv.get("reach_days", {}), kv.get("packaging_seen", {})
    published = {v["id"]: v["published"] for v in kv.get("my_channel", {}).get("videos", [])}
    out = [{**c, **repackaging.judge(c, changes, reach, published)} for c in changes]
    busy = {c["video_id"] for c in out if not c["done"]}
    return {"changes": out, "outlook": repackaging.outlook(reach, published, busy),
            "through": max(reach, default=None), "started": seen.get("started")}


def save_packaging_change(b, change_id=None):
    """Add a change by hand, or correct one (date and what changed)."""
    day, what = str(b.get("date", "")), b.get("what")
    try:
        day = date.fromisoformat(day).isoformat()
    except ValueError:
        raise ValueError("Pick the day you made the change")
    if day > datetime.now(LOCAL_TZ).date().isoformat():
        raise ValueError("That day hasn't happened yet")
    if what not in ("title", "thumbnail", "both"):
        raise ValueError("Say what changed: title, thumbnail or both")
    # Your day and YouTube's Pacific day overlap, so the day before is mixed too
    since = repackaging.shift(day, -1)
    with write_lock, db() as conn:
        if change_id is not None:
            if not conn.execute("UPDATE packaging_changes SET what=?, since=?, changed_on=? WHERE id=?",
                                (what, since, day, change_id)).rowcount:
                raise ValueError("That change is no longer in the log")
            return
        kv = {k: json.loads(v) for k, v in conn.execute(
            "SELECT key, value FROM kv WHERE key IN ('my_channel', 'packaging_seen')")}
        video = next((v for v in kv.get("my_channel", {}).get("videos", []) if v["id"] == b.get("video_id")), None)
        if not video:
            raise ValueError("Pick one of your videos")
        if day < video["published"]:
            raise ValueError("That's before the video was published")
        seen = kv.get("packaging_seen", {}).get("videos", {}).get(video["id"], {})
        conn.execute("INSERT INTO packaging_changes (video_id, what, since, changed_on, old_title, new_title,"
                     " new_thumb, source) VALUES (?, ?, ?, ?, ?, ?, ?, 'manual')",
                     (video["id"], what, since, day, (b.get("old_title") or "").strip() or None, video["title"], seen.get("thumb")))


CACHE_HOURS = 20   # deep-dive data older than this is fetched again


def cached(key, fetch, fresh=False, hours=CACHE_HOURS):
    """kv-backed cache for deep-dive pieces. `fetch` returns (value, permanent): a permanent value
    (a launch curve whose 90 days are over) is never fetched again."""
    with db() as conn:
        row = conn.execute("SELECT value, updated FROM kv WHERE key=?", (key,)).fetchone()
    if row and not fresh:
        saved = json.loads(row[0])
        age = datetime.now(timezone.utc) - datetime.fromisoformat(row[1])
        if saved.get("permanent") or age < timedelta(hours=hours):
            return saved["value"]
    value, permanent = fetch()
    with write_lock, db() as conn:
        conn.execute("INSERT INTO kv (key, value, updated) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE"
                     " SET value=excluded.value, updated=excluded.updated",
                     (key, json.dumps({"value": value, "permanent": permanent}, ensure_ascii=False), now_iso()))
    return value


def channel_avatars(ids):
    """{channel_id: avatar url} for the Thumbnails page feed. Kept for 30 days per channel;
    the misses are fetched 50 to a call (1 API unit each)."""
    ids = [c for c in dict.fromkeys(ids) if re.fullmatch(r"UC[\w-]{22}", c)][:200]
    out, missing, fresh_after = {}, [], datetime.now(timezone.utc) - timedelta(days=30)
    with db() as conn:
        for cid in ids:
            row = conn.execute("SELECT value, updated FROM kv WHERE key=?", (f"avatar:{cid}",)).fetchone()
            if row and datetime.fromisoformat(row[1]) > fresh_after:
                out[cid] = json.loads(row[0])
            else:
                missing.append(cid)
    key = of.load_key()
    for chunk in discover.batched(missing):
        for c in of.get("channels", key, part="snippet", id=",".join(chunk))["items"]:
            t = c["snippet"].get("thumbnails", {})
            out[c["id"]] = (t.get("default") or t.get("medium") or {}).get("url")
            with write_lock, db() as conn:
                conn.execute("INSERT INTO kv (key, value, updated) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE"
                             " SET value=excluded.value, updated=excluded.updated",
                             (f"avatar:{c['id']}", json.dumps(out[c["id"]]), now_iso()))
    return out


def video_deep(vid, peers, fresh=False):
    """Everything the video page needs beyond the saved channel data: launch curves for the video
    and its comparison set, its recent daily views, and its traffic sources and search terms.
    Peers' curves are fetched in parallel; after the first visit nearly all of it comes from cache."""
    with db() as conn:
        mine = conn.execute("SELECT value FROM kv WHERE key='my_channel'").fetchone()
    published = {v["id"]: v["published"] for v in json.loads(mine[0]).get("videos", [])} if mine else {}
    if vid not in published:
        raise ValueError("Not one of your long-form videos (refresh Videos first)")
    ids = [vid] + [p for p in peers if p in published and p != vid]

    def launch(i):
        rows = cached(f"launch:{i}", lambda: my_channel.launch_curve(i, published[i]), fresh and i == vid)
        if rows and len(rows[0]) < 4:  # saved before engaged views were added
            rows = cached(f"launch:{i}", lambda: my_channel.launch_curve(i, published[i]), True)
        return i, rows
    with ThreadPoolExecutor(6) as pool:
        curves = dict(pool.map(launch, ids))
    return {
        "id": vid,
        "launch": curves,
        "recent": cached(f"recent:{vid}", lambda: (my_channel.recent_curve(vid), False), fresh),
        "traffic": cached(f"vtraffic:{vid}", lambda: (my_channel.video_traffic(vid, published[vid]), False), fresh),
        "updated": now_iso(),
    }


def first_week(fresh=False):
    """{video_id: [engaged views, subscribers gained, complete, views]} over each long-form video's first 7 days,
    read from the same cached launch curves the video page uses (first run: one call per video)."""
    with db() as conn:
        mine = conn.execute("SELECT value FROM kv WHERE key='my_channel'").fetchone()
    published = {v["id"]: v["published"] for v in json.loads(mine[0]).get("videos", [])} if mine else {}

    def week(i):
        try:
            rows = cached(f"launch:{i}", lambda: my_channel.launch_curve(i, published[i]), fresh)
            if rows and len(rows[0]) < 4:  # saved before engaged views were added
                rows = cached(f"launch:{i}", lambda: my_channel.launch_curve(i, published[i]), True)
        except Exception:
            return i, None
        days = rows[:7]
        # [engaged views, subs gained, complete, views]
        return i, [sum(r[3] for r in days), sum(r[2] for r in days), len(days) == 7, sum(r[1] for r in days)]
    with ThreadPoolExecutor(6) as pool:
        return {i: w for i, w in pool.map(week, published) if w}


def retention_curve(vid, published, fresh=False):
    """One video's retention curve, saved in kv; a published video's curve barely moves."""
    with db() as conn:
        row = conn.execute("SELECT value FROM kv WHERE key=?", (f"retention:{vid}",)).fetchone()
    if row and not fresh:
        return json.loads(row[0])
    curve = {"video": vid, "points": my_channel.retention(vid, published), "updated": now_iso()}
    with write_lock, db() as conn:
        conn.execute("INSERT INTO kv (key, value, updated) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE"
                     " SET value=excluded.value, updated=excluded.updated",
                     (f"retention:{vid}", json.dumps(curve), now_iso()))
    return curve


def hold30():
    """{video_id: % still watching at 30 seconds} for every long-form video. YouTube files a video
    under "above typical intros" at 50%+. First run fetches each curve (one call per video)."""
    with db() as conn:
        mine = conn.execute("SELECT value FROM kv WHERE key='my_channel'").fetchone()
    vids = json.loads(mine[0]).get("videos", []) if mine else []

    def one(v):
        try:
            h = my_channel.hold_at(retention_curve(v["id"], v["published"])["points"], v["seconds"])
            return v["id"], None if h is None else round(h * 100, 1)
        except Exception:
            return v["id"], None
    with ThreadPoolExecutor(6) as pool:
        return {i: h for i, h in pool.map(one, vids) if h is not None}


def competitor_data(ids, fresh=False):
    """Public report for each competitor channel, cached for CACHE_HOURS, fetched in parallel."""
    key = of.load_key()
    out, errors = [], {}

    def one(cid):
        try:
            return cached(f"comp:{cid}", lambda: (competitors.channel_report(cid, key), False), fresh), None
        except Exception as e:
            return None, (cid, api_error(e))
    with ThreadPoolExecutor(6) as pool:
        for rep, err in pool.map(one, ids):
            if rep: out.append(rep)
            else: errors[err[0]] = err[1]
    return out, errors


def job_thread(fn, *args):
    """Long jobs (playlist import, rescore) run like a scout: in the background,
    reporting progress through scout_state."""
    of.QUOTA["units"] = 0
    try:
        msg = fn(*args, progress=progress_reporter())
        scout_state.update(progress=1.0)
        scout_state.update(error=None, message=msg)
    except JobCancelled:
        scout_state.update(error=None, message="Stopped. Anything saved before the stop is kept")
    except Exception as e:
        scout_state.update(error=api_error(e), message="Job failed")
    finally:
        scout_state.update(running=False, last_run=now_iso(), units=of.QUOTA["units"], job=None, sections=[])


def playlist_id_from(text):
    """A playlist link without a specific video (v=) in it, else None."""
    m = re.search(r"[?&]list=([\w-]+)", text)
    return m.group(1) if m and not re.search(r"[?&]v=", text) else None




def add_pasted_video(text):
    """Score one video against its channel's average and add it as a Manual card,
    whether or not it passes the bar (the card says so). A playlist link imports
    the whole playlist."""
    key = of.load_key()
    vid = video_id_from(text)
    with write_lock, db() as conn:  # pasting a link on purpose overrides an earlier expired kill
        conn.execute("DELETE FROM forgotten WHERE video_id=?", (vid,))
    with db() as conn:
        if conn.execute("SELECT 1 FROM signals WHERE video_id=?", (vid,)).fetchone():
            return "Already on the board"
    found = discover.video_details([vid], key)
    if not found:
        raise ValueError("Video not found on YouTube")
    v = found[0]
    if v["seconds"] <= of.SHORTS_MAX_SECONDS:
        raise ValueError("That's a Short. Scores compare long-form videos, so Shorts aren't added")
    r = of.score_channel(v["channel_id"], key, LOOKBACK_DAYS, extra=[v])
    v = r["extra"][0]
    if not v["baseline"]:
        raise ValueError("No earlier long-form videos on that channel to compare against")
    with write_lock, db() as conn:
        save_signal(conn, v, r, "Manual", now_iso())
    verdict = "passes" if v["score"] >= r["min_score"] else "is below"
    return f"Added: {v['score']:.2f}× {verdict} the {r['min_score']:g}× bar"


# --- channels --------------------------------------------------------------

def resolve_channel(text, key):
    """Accept a channel ID, @handle, or channel URL."""
    text = text.strip()
    m = re.search(r"(UC[\w-]{22})", text)
    params = {"id": m.group(1)} if m else None
    if not params:
        m = re.search(r"@([\w.\-]+)", text)
        if not m:
            raise ValueError("Paste a channel URL, @handle or UC… channel ID")
        params = {"forHandle": "@" + m.group(1)}
    items = of.get("channels", key, part="snippet,statistics", **params).get("items", [])
    if not items:
        raise ValueError("Channel not found on YouTube")
    ch = items[0]
    return ch["id"], ch["snippet"]["title"], int(ch["statistics"].get("subscriberCount", 0))


def expire_killed():
    """Killed cards disappear KILL_EXPIRY_DAYS after the kill. Their IDs go into `forgotten`
    so a later scout doesn't bring them back as New."""
    cutoff = f"julianday('now') - julianday(killed_at) > {KILL_EXPIRY_DAYS}"
    with write_lock, db() as conn:
        conn.execute(f"INSERT OR IGNORE INTO forgotten (video_id, killed_at) SELECT video_id, killed_at"
                     f" FROM signals WHERE status = 'Killed' AND {cutoff}")
        conn.execute(f"DELETE FROM signals WHERE status = 'Killed' AND {cutoff}")


def kill_outdated(status="New"):
    """Move cards in one tab that were published more than OUTDATED_DAYS ago to Killed, where the
    normal 30-day kill expiry takes over. New is done automatically; Parked and Promoted only
    when you press their button, so triaged ideas never vanish without you choosing it."""
    with write_lock, db() as conn:
        return conn.execute("UPDATE signals SET status = 'Killed', killed_at = ? WHERE status = ?"
                            " AND julianday('now') - julianday(COALESCE(published_at, published))"
                            f" > {OUTDATED_DAYS}", (now_iso(), status)).rowcount


def state():
    kill_outdated()
    expire_killed()
    with db() as conn:
        channels = [dict(r) for r in conn.execute("SELECT * FROM channels ORDER BY grp, title")]
        signals = [dict(r) for r in conn.execute(
            "SELECT s.*, COALESCE(c.title, s.channel_title) AS channel,"
            " COALESCE(c.subscribers, s.subscribers) AS subscribers, c.grp FROM signals s"
            " LEFT JOIN channels c ON c.id = s.channel_id ORDER BY s.score DESC")]
        keywords = [dict(r) for r in conn.execute("SELECT * FROM keywords ORDER BY kind DESC, pillar, lang, term")]
        suggested = [dict(r) for r in conn.execute(
            "SELECT d.*, COUNT(s.video_id) AS hits, MAX(s.score / s.min_score) AS best_ratio,"
            " MAX(s.score) AS best_score FROM discovered d"
            " JOIN signals s ON s.channel_id = d.id AND s.source = 'Search'"
            " WHERE d.dismissed = 0 AND d.id NOT IN (SELECT id FROM channels)"
            " GROUP BY d.id HAVING hits >= ? OR best_ratio >= ?"
            " ORDER BY hits DESC, best_ratio DESC", (SUGGEST_MIN_HITS, SUGGEST_STRONG_RATIO))]
    return {"channels": channels, "signals": signals, "keywords": keywords, "suggested": suggested,
            "scout": scout_state, "lookback_days": LOOKBACK_DAYS, "search_days": discover.SEARCH_DAYS,
            "kill_expiry_days": KILL_EXPIRY_DAYS, "instagram": instagram_state()}


# --- http ------------------------------------------------------------------

class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def send_asset(self, path):
        """Serve a CSS/JS file from static/, refusing anything outside it."""
        f = (STATIC / path.lstrip("/")).resolve()
        if f.suffix not in ASSET_TYPES or STATIC.resolve() not in f.parents or not f.is_file():
            return self.send_json({"error": "not found"}, 404)
        body = f.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ASSET_TYPES[f.suffix])
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")  # edits show on a normal reload
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, data, code=200):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    def send_page(self, page, code=200):
        body = page.encode()
        self.send_response(code)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_jpeg(self, path):
        body = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "image/jpeg")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "max-age=604800")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        if url.path == "/oauth/start":
            try:
                target = youtube_auth.auth_url(PORT)
            except youtube_auth.NotConnected as e:
                return self.send_page(f"<p>{e}</p>", 400)
            print("Sign-in: sending browser to Google", flush=True)
            self.send_response(302)
            self.send_header("Location", target)
            self.end_headers()
            return
        if url.path == "/oauth/callback":
            try:
                ok, msg = youtube_auth.handle_callback(urllib.parse.parse_qs(url.query), PORT)
            except Exception as e:
                ok, msg = False, f"Sign-in failed: {api_error(e)}"
            print(f"Sign-in callback: {'OK' if ok else 'FAILED'} - {msg}", flush=True)
            if ok and re.search(r"login|reconnect|sign.?in|token", scout_state.get("error") or "", re.I):
                scout_state.update(error=None, message="YouTube reconnected")  # the old login failure no longer applies
            return self.send_page(
                f'<meta http-equiv="refresh" content="{2 if ok else 30};url=/">'
                f'<body style="font:16px system-ui;padding:40px">{"✅" if ok else "⚠️"} {msg}</body>')
        if url.path == "/instagram/check":
            # Is the token good, and can other creators' posts be read with it?
            lines, me = [], instagram.status()
            if me["connected"]:
                lines.append(f"✅ Connected as @{me['username']}")
                try:
                    t = instagram.access_test()
                    lines.append(f"✅ Lookup works: read {t['posts']} posts from @{t['username']}, "
                                 f"{t['reels_with_views']} of {t['reels']} reels with view counts")
                except (instagram.MetaError, instagram.NotConnected) as e:
                    lines.append(f"⚠️ {e}")
                except OSError:
                    lines.append("⚠️ Couldn't reach Meta")
            else:
                lines.append(f"⚠️ {me['reason']}")
            return self.send_page('<meta charset="utf-8"><body style="font:16px system-ui;padding:40px">'
                                  + "".join(f"<p>{html.escape(x)}</p>" for x in lines) + "</body>")
        if url.path == "/api/instagram":
            return self.send_json(instagram.status())
        if url.path == "/api/instagram/lookup":
            # ?username=natgeo → that account's followers and latest posts
            try:
                return self.send_json(instagram.lookup(urllib.parse.parse_qs(url.query).get("username", [""])[0]))
            except (instagram.MetaError, instagram.NotConnected) as e:
                return self.send_json({"error": str(e)}, 400)
        cover = re.fullmatch(r"/ig-cover/(\d+)\.jpg", url.path)
        if cover:
            f = IG_COVERS / f"{cover.group(1)}.jpg"
            if not f.is_file():
                return self.send_json({"error": "not found"}, 404)
            return self.send_jpeg(f)
        thumb = re.fullmatch(r"/my-thumb/([\w-]{11}-[0-9a-f]{12})\.jpg", url.path)
        if thumb:
            f = PACK_THUMBS / f"{thumb.group(1)}.jpg"
            return self.send_jpeg(f) if f.is_file() else self.send_json({"error": "not found"}, 404)
        if url.path == "/api/repackaging":
            return self.send_json(packaging_state())
        if url.path == "/api/youtube":
            return self.send_json(youtube_auth.status())
        if url.path == "/api/mychannel/retention":
            # One video's retention curve; cached, since a published video's curve barely moves
            vid = urllib.parse.parse_qs(url.query).get("video", [""])[0]
            if not re.fullmatch(r"[\w-]{11}", vid):
                return self.send_json({"error": "bad video id"}, 400)
            with db() as conn:
                mine = conn.execute("SELECT value FROM kv WHERE key='my_channel'").fetchone()
            published = next((v["published"] for v in json.loads(mine[0]).get("videos", []) if v["id"] == vid),
                             my_channel.SINCE) if mine else my_channel.SINCE
            try:
                return self.send_json(retention_curve(vid, published, fresh="fresh" in url.query))
            except Exception as e:
                return self.send_json({"error": api_error(e)}, 400)
        if url.path == "/api/mychannel/video":
            q = urllib.parse.parse_qs(url.query)
            vid = q.get("id", [""])[0]
            peers = [p for p in q.get("peers", [""])[0].split(",") if re.fullmatch(r"[\w-]{11}", p)][:20]
            if not re.fullmatch(r"[\w-]{11}", vid):
                return self.send_json({"error": "bad video id"}, 400)
            try:
                return self.send_json(video_deep(vid, peers, fresh="fresh" in q))
            except Exception as e:
                return self.send_json({"error": api_error(e)}, 400)
        if url.path == "/api/mychannel/subs":
            # The Live count view: YouTube's rounded count now, plus the exact total from Analytics (re-read hourly)
            try:
                public = youtube_auth.my_channel()[2]
                return self.send_json({"public": public, **cached("subs_counted", lambda: (my_channel.subs_counted(), False), hours=1)})
            except Exception as e:
                return self.send_json({"error": api_error(e)}, 400)
        if url.path == "/api/mychannel/firstweek":
            try:
                return self.send_json(first_week(fresh="fresh" in urllib.parse.parse_qs(url.query)))
            except Exception as e:
                return self.send_json({"error": api_error(e)}, 400)
        if url.path == "/api/mychannel/hold30":
            try:
                return self.send_json(hold30())
            except Exception as e:
                return self.send_json({"error": api_error(e)}, 400)
        if url.path == "/api/avatars":
            # ?ids=UC...,UC... → {id: avatar url}, for the Thumbnails page
            ids = urllib.parse.parse_qs(url.query).get("ids", [""])[0].split(",")
            try:
                return self.send_json(channel_avatars(ids))
            except Exception as e:
                return self.send_json({"error": api_error(e)}, 400)
        if url.path == "/api/competitors":
            # ?group=Direct (a watchlist group) or ?id=UC... (one channel); &fresh skips the cache
            q = urllib.parse.parse_qs(url.query)
            with db() as conn:
                groups = sorted({g for (g,) in conn.execute("SELECT grp FROM channels WHERE active=1")})
                if "id" in q:
                    ids = [c for c in q["id"][:1] if re.fullmatch(r"UC[\w-]{22}", c)]
                    group = None
                else:
                    group = q.get("group", ["Direct"])[0]
                    ids = [c for (c,) in conn.execute("SELECT id FROM channels WHERE grp=? AND active=1", (group,))]
            try:
                chans, errors = competitor_data(ids, fresh="fresh" in q)
            except Exception as e:
                return self.send_json({"error": api_error(e)}, 400)
            return self.send_json({"group": group, "groups": groups, "channels": chans, "errors": errors, "updated": now_iso()})
        if url.path == "/api/mychannel":
            with db() as conn:
                row = conn.execute("SELECT value FROM kv WHERE key='my_channel'").fetchone()
            return self.send_json(json.loads(row[0]) if row else {})
        if url.path.startswith(("/css/", "/js/")):
            return self.send_asset(url.path)
        if url.path in PAGES or url.path in ("/", "/index.html"):
            body = page_html(PAGES[url.path]).encode() if url.path in PAGES else INDEX.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif self.path == "/api/state":
            self.send_json(state())
        else:
            self.send_json({"error": "not found"}, 404)

    def do_POST(self):
        parts = self.path.strip("/").split("/")
        try:
            if parts == ["api", "scout"]:
                b = self.body()
                # "scopes": any of channels/keywords/formats; the older single "scope" ("all" or one) still works
                if "scopes" in b:  # an explicit empty list is refused below, never read as "all"
                    scopes = set(b["scopes"] or [])
                else:
                    scopes = {b["scope"]} if b.get("scope") not in (None, "all") else set(SCOUT_SCOPES)
                if not scopes or not scopes <= set(SCOUT_SCOPES):
                    return self.send_json({"error": "Pick at least one of Channels, Topics or Formats"}, 400)
                if not scout_state["running"]:
                    scout_state.update(running=True, error=None, progress=0, cancel=False, message="Starting…")
                    threading.Thread(target=scout_thread, args=(scopes,), daemon=True).start()
                return self.send_json(state())

            if parts == ["api", "videos"]:
                url = self.body().get("url", "")
                list_id = playlist_id_from(url)
                if list_id:
                    if scout_state["running"]:
                        return self.send_json({"error": "Wait for the current run to finish"}, 400)
                    scout_state.update(running=True, error=None, progress=0, cancel=False, message="Reading playlist…")
                    threading.Thread(target=job_thread, args=(lambda progress: add_playlist(
                        list_id, of.load_key(), progress),), daemon=True).start()
                    return self.send_json({**state(), "message": "Importing playlist… progress is in the status line", "job": True})
                return self.send_json({**state(), "message": add_pasted_video(url)})

            if parts == ["api", "youtube", "disconnect"]:
                youtube_auth.disconnect()
                return self.send_json(youtube_auth.status())

            if parts[:2] == ["api", "repackaging"] and len(parts) in (2, 3):
                save_packaging_change(self.body(), parts[2] if len(parts) == 3 else None)
                return self.send_json(packaging_state())

            if parts == ["api", "mychannel", "refresh"]:
                b = self.body()
                sections = tuple(n for n in b.get("sections") or my_channel.SECTIONS if n in my_channel.SECTIONS)
                if b.get("auto") and (scout_state["running"] or not youtube_auth.TOKEN_FILE.exists()):
                    return self.send_json(state())  # page-load refresh: skip quietly if busy or not connected
                if scout_state["running"]:
                    return self.send_json({"error": "Wait for the current run to finish"}, 400)
                scout_state.update(running=True, error=None, progress=0, cancel=False, message="My channel: starting…", job="my_channel",
                                   sections=list(sections))
                threading.Thread(target=job_thread, args=(
                    lambda progress: refresh_my_channel(progress, sections),), daemon=True).start()
                return self.send_json(state())

            if parts == ["api", "signals", "kill-outdated"]:
                status = self.body().get("status")
                if status not in ("Parked", "Promoted"):
                    return self.send_json({"error": "Only Parked or Promoted"}, 400)
                n = kill_outdated(status)
                return self.send_json({**state(), "message": f"Killed {n} outdated {status} cards"})

            if parts == ["api", "instagram", "scout"]:
                if scout_state["running"]:
                    return self.send_json({"error": "Wait for the current run to finish"}, 400)
                scout_state.update(running=True, error=None, progress=0, cancel=False, message="Instagram: starting…",
                                   job="instagram")
                threading.Thread(target=job_thread, args=(scout_instagram,), daemon=True).start()
                return self.send_json(state())

            if parts == ["api", "instagram", "accounts"]:
                result = add_instagram_accounts(self.body().get("input", ""))
                return self.send_json({**state(), **result})

            if parts[:3] == ["api", "instagram", "accounts"] and len(parts) == 4:
                with write_lock, db() as conn:
                    conn.execute("UPDATE ig_accounts SET active=? WHERE username=?",
                                 (int(bool(self.body().get("active"))), parts[3]))
                return self.send_json(state())

            if parts[:3] == ["api", "instagram", "reels"] and len(parts) == 4:
                status = self.body().get("status")
                if status not in STATUSES:
                    return self.send_json({"error": "bad status"}, 400)
                with write_lock, db() as conn:
                    conn.execute("UPDATE ig_reels SET status=?, killed_at=? WHERE id=?",
                                 (status, now_iso() if status == "Killed" else None, parts[3]))
                return self.send_json(state())

            if parts == ["api", "stop"]:
                if scout_state["running"]:
                    scout_state.update(cancel=True, message="Stopping after the current step…")
                return self.send_json(state())

            if parts == ["api", "rescore"]:
                if scout_state["running"]:
                    return self.send_json({"error": "Wait for the current run to finish"}, 400)
                scout_state.update(running=True, error=None, progress=0, cancel=False, message="Rescoring…")
                threading.Thread(target=job_thread, args=(rescore_all,), daemon=True).start()
                return self.send_json(state())

            if parts[:2] == ["api", "signals"] and len(parts) == 3:
                status = self.body().get("status")
                if status not in STATUSES:
                    return self.send_json({"error": "bad status"}, 400)
                with write_lock, db() as conn:
                    conn.execute("UPDATE signals SET status=?, killed_at=? WHERE video_id=?",
                                 (status, now_iso() if status == "Killed" else None, parts[2]))
                return self.send_json(state())

            if parts == ["api", "channels"]:
                b = self.body()
                grp = b.get("group") if b.get("group") in GROUPS else "Direct"
                cid, title, subs = resolve_channel(b.get("input", ""), of.load_key())
                with write_lock, db() as conn:
                    conn.execute(
                        "INSERT INTO channels (id, title, grp, subscribers, min_score) VALUES (?, ?, ?, ?, ?)"
                        " ON CONFLICT(id) DO UPDATE SET active=1, grp=excluded.grp",
                        (cid, title, grp, subs, of.min_score_for(subs)))
                return self.send_json(state())

            if parts[:2] == ["api", "channels"] and len(parts) == 3:
                b = self.body()
                with write_lock, db() as conn:
                    if "active" in b:
                        conn.execute("UPDATE channels SET active=? WHERE id=?", (int(bool(b["active"])), parts[2]))
                    if b.get("group") in GROUPS:
                        conn.execute("UPDATE channels SET grp=? WHERE id=?", (b["group"], parts[2]))
                return self.send_json(state())

            if parts[:2] == ["api", "suggested"] and len(parts) == 4 and parts[3] == "dismiss":
                with write_lock, db() as conn:
                    conn.execute("UPDATE discovered SET dismissed=1 WHERE id=?", (parts[2],))
                return self.send_json(state())

            if parts == ["api", "keywords"]:
                b = self.body()
                term = (b.get("term") or "").strip()
                if not term:
                    return self.send_json({"error": "Type a keyword"}, 400)
                lang = b.get("lang") if b.get("lang") in LANGS else "TH"
                kind = b.get("kind") if b.get("kind") in KINDS else "topic"
                with write_lock, db() as conn:
                    conn.execute(
                        "INSERT INTO keywords (term, lang, pillar, kind) VALUES (?, ?, ?, ?)"
                        " ON CONFLICT(term) DO UPDATE SET active=1, lang=excluded.lang, pillar=excluded.pillar,"
                        " kind=excluded.kind",
                        (term, lang, (b.get("pillar") or "").strip() if kind == "topic" else "", kind))
                return self.send_json(state())

            if parts[:2] == ["api", "keywords"] and len(parts) == 3:
                b = self.body()
                with write_lock, db() as conn:
                    if "active" in b:
                        conn.execute("UPDATE keywords SET active=? WHERE id=?", (int(bool(b["active"])), parts[2]))
                return self.send_json(state())
        except Exception as e:
            return self.send_json({"error": api_error(e)}, 400)
        self.send_json({"error": "not found"}, 404)

    def do_DELETE(self):
        parts = self.path.strip("/").split("/")
        if parts[:3] == ["api", "instagram", "accounts"] and len(parts) == 4:
            with write_lock, db() as conn:  # their cards stay, as with YouTube channels
                conn.execute("DELETE FROM ig_accounts WHERE username=?", (parts[3],))
            return self.send_json(state())
        if parts[:2] == ["api", "repackaging"] and len(parts) == 3:
            with write_lock, db() as conn:
                conn.execute("DELETE FROM packaging_changes WHERE id=?", (parts[2],))
            return self.send_json(packaging_state())
        table = {"channels": "channels", "keywords": "keywords"}.get(parts[1] if len(parts) == 3 else "")
        if parts[0] == "api" and table:
            with write_lock, db() as conn:
                conn.execute(f"DELETE FROM {table} WHERE id=?", (parts[2],))
            return self.send_json(state())
        self.send_json({"error": "not found"}, 404)


def backfill_published_at():
    """Older rows only stored the publish date; fetch exact times (1 unit per 50 videos)."""
    with db() as conn:
        ids = [r["video_id"] for r in conn.execute("SELECT video_id FROM signals WHERE published_at IS NULL")]
    if not ids:
        return
    try:
        key = of.load_key()
        for v in discover.video_details(ids, key):
            with write_lock, db() as conn:
                conn.execute("UPDATE signals SET published_at=? WHERE video_id=?", (v["published_at"], v["id"]))
    except Exception as e:
        print("Could not backfill publish times:", api_error(e))


def apply_current_bars():
    """Re-apply outlier_filter's pass bars to stored rows, so a bar change takes effect
    without a rescan. Untriaged (New) cards that no longer pass are dropped; cards you
    already promoted, parked or killed are kept."""
    with write_lock, db() as conn:
        for table, subs_col in (("signals", "subscribers"), ("channels", "subscribers"), ("discovered", "subscribers")):
            rows = conn.execute(f"SELECT rowid, {subs_col} FROM {table} WHERE {subs_col} IS NOT NULL").fetchall()
            conn.executemany(f"UPDATE {table} SET min_score=? WHERE rowid=?",
                             [(of.min_score_for(r[1]), r[0]) for r in rows])
        # Manual cards are allowed below the bar, so they're never dropped
        dropped = conn.execute(
            "DELETE FROM signals WHERE status = 'New' AND score < min_score AND source != 'Manual'").rowcount
    if dropped:
        print(f"Dropped {dropped} New cards that no longer pass the current bars")


if __name__ == "__main__":
    init_db()
    backfill_published_at()
    apply_current_bars()
    with write_lock, db() as conn:  # cards killed before kills had a date start their 30 days now
        conn.execute("UPDATE signals SET killed_at=? WHERE status='Killed' AND killed_at IS NULL", (now_iso(),))
    if DAILY_SCOUT_AT:
        threading.Thread(target=daily_scheduler, daemon=True).start()
        print(f"Daily scout on at {DAILY_SCOUT_AT} (UTC{LOCAL_TZ.utcoffset(None).total_seconds() / 3600:+g})")
    print(f"Outlier Lab running at http://localhost:{PORT}", flush=True)
    ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
