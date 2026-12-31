"""Instagram: looking up other creators' public posts. No Facebook Page needed.

One file, next to the YouTube ones (never in the repo):
    ~/.config/content-scout/instagram.json    {"access_token": "..."}

The token comes from Meta's App Dashboard: Use cases > Manage messaging & content on
Instagram > API setup with Unified login > Generate access tokens. When it stops
working, generate another and paste it over the old one.

Your Instagram must be a Business or Creator account, and lookups ("Business
Discovery") only work on Business or Creator accounts too.
"""
import json
import re
import statistics
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from outlier_lab.youtube_auth import CONFIG, NotConnected

TOKEN_FILE = CONFIG / "instagram.json"
VERSION = "v27.0"
GRAPH = f"https://graph.facebook.com/{VERSION}"
USERNAME = re.compile(r"[A-Za-z0-9._]{1,30}")
MEDIA_FIELDS = "id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,view_count,like_count,comments_count"

# Scoring: a reel's views ÷ the median views of the creator's reels posted before it. A median, because
# one viral reel would drag an average up and hide the next few good ones.
PASS_BAR = 3.0
POSTS_READ = 100         # latest posts read per creator (one request), carousels included
CANDIDATE_DAYS = 90      # only reels this recent can become cards
BASELINE_SIZE = 30       # reels in a baseline
MIN_BASELINE = 10        # fewer earlier reels than this and the reel isn't scored
SETTLE_DAYS = 3          # newer reels are still collecting views, so they stay out of baselines
NOT_FOUND = 110
RATE_LIMITS = {4, 17, 32, 613}
NOT_PROFILES = {"p", "reel", "reels", "tv", "explore", "stories", "accounts", "direct"}


class MetaError(Exception):
    """Meta refused a request; the message is Meta's own explanation."""

    def __init__(self, message, code=None):
        super().__init__(message)
        self.code = code


def _token():
    try:
        token = json.loads(TOKEN_FILE.read_text()).get("access_token", "").strip()
    except FileNotFoundError:
        raise NotConnected(f"Missing {TOKEN_FILE}")
    except (ValueError, AttributeError):
        raise NotConnected(f"{TOKEN_FILE} isn't valid JSON. Check the quotes.")
    if not token:
        raise NotConnected(f"Add your Instagram access token to {TOKEN_FILE}")
    return token


def _request(path, params, token):
    """GET the Graph API. The token goes in a header, so it never shows up in a URL or an error."""
    req = urllib.request.Request(f"{GRAPH}/{path}?" + urllib.parse.urlencode(params),
                                 headers={"Authorization": f"Bearer {token}"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try:
            err = json.load(e)["error"]
        except (ValueError, KeyError, TypeError):
            raise MetaError(f"Meta returned an error (HTTP {e.code})") from None
        if err.get("code") == 190:  # expired or revoked login
            raise NotConnected("Meta rejected the Instagram token. Generate a new one.") from None
        if err.get("code") in RATE_LIMITS:
            raise MetaError("Meta's request limit is reached. Try again in about an hour", err["code"]) from None
        detail = err.get("error_user_msg") or err.get("message") or "Unknown error"
        raise MetaError(f"{detail} (Meta code {err.get('code')})", err.get("code")) from None


def _account(token):
    """Your own Instagram account: every lookup is made on its behalf."""
    found = _request("me/assigned_instagram_accounts", {"fields": "id,username"}, token).get("data", [])
    if not found:
        raise MetaError("This token isn't tied to an Instagram account. Add yours in the dashboard, then generate a new one.")
    return found[0]


def lookup(username, limit=25, me=None):
    """Another Business/Creator account's followers and latest posts. `me` is your own account ID,
    passed in when looking up several so it's only fetched once.

    view_count and like_count are missing on posts where the owner hides them."""
    username = username.strip().lstrip("@")
    if not USERNAME.fullmatch(username):
        raise MetaError("That isn't an Instagram username")
    token = _token()
    fields = f"business_discovery.username({username}){{username,name,followers_count,media_count,media.limit({int(limit)}){{{MEDIA_FIELDS}}}}}"
    try:
        found = _request(me or _account(token)["id"], {"fields": fields}, token)["business_discovery"]
    except MetaError as e:
        if e.code == NOT_FOUND:
            raise MetaError(f"Can't read @{username}. Check the spelling; personal and private accounts can't be read either",
                            e.code) from None
        raise
    found["media"] = found.get("media", {}).get("data", [])
    return found


def my_id():
    return _account(_token())["id"]


def usernames_from(text):
    """@names, plain names and profile links, separated by spaces, commas or new lines."""
    names = []
    for part in re.split(r"[\s,]+", text.strip()):
        link = re.search(r"instagram\.com/([^/?#]+)", part, re.I)
        name = (link.group(1) if link else part).lstrip("@").lower()
        if not name:
            continue
        if not USERNAME.fullmatch(name) or (link and name in NOT_PROFILES):
            raise MetaError(f"“{part}” isn't an Instagram username or profile link")
        names.append(name)
    return list(dict.fromkeys(names))


def score_reels(posts, now=None):
    """Every reel young enough to be a card, with its score. Reels without enough earlier ones to
    compare against, or whose views are hidden, are left out."""
    now = now or datetime.now(timezone.utc)
    reels = []
    for p in posts:
        if p.get("media_product_type") == "REELS" and p.get("view_count") is not None:
            posted = datetime.strptime(p["timestamp"], "%Y-%m-%dT%H:%M:%S%z")
            reels.append((posted, (now - posted).total_seconds() / 86400, p))
    reels.sort(key=lambda r: r[0], reverse=True)
    out = []
    for i, (posted, age, p) in enumerate(reels):
        base = [q["view_count"] for _, q_age, q in reels[i + 1:] if q_age >= SETTLE_DAYS][:BASELINE_SIZE]
        usual = statistics.median(base) if len(base) >= MIN_BASELINE else 0
        if age <= CANDIDATE_DAYS and usual:
            out.append({"id": p["id"], "caption": p.get("caption") or "", "url": p.get("permalink") or "",
                        "thumbnail": p.get("thumbnail_url"), "published_at": posted.isoformat(),
                        "views": p["view_count"], "likes": p.get("like_count"), "comments": p.get("comments_count"),
                        "median_views": usual, "score": p["view_count"] / usual})
    return out


def scan(username, me):
    """One creator: who they are, their usual reel views now, and their scored reels."""
    found = lookup(username, POSTS_READ, me)
    now = datetime.now(timezone.utc)
    views = [p["view_count"] for p in found["media"]
             if p.get("media_product_type") == "REELS" and p.get("view_count") is not None
             and (now - datetime.strptime(p["timestamp"], "%Y-%m-%dT%H:%M:%S%z")).days >= SETTLE_DAYS][:BASELINE_SIZE]
    return {"username": username, "name": found.get("name") or "", "followers": found.get("followers_count"),
            "median_views": statistics.median(views) if views else None, "baseline_reels": len(views),
            "reels": score_reels(found["media"], now)}


def picture(url):
    """A reel's cover image. Meta's links expire within days, so the app keeps its own copy."""
    with urllib.request.urlopen(url, timeout=20) as r:
        if not r.headers.get("Content-Type", "").startswith("image/jpeg"):
            return None
        return r.read(5_000_000)


def access_test(username="instagram"):
    """Can we read another creator's posts, and do they carry view counts?"""
    found = lookup(username, limit=12)
    posts = found["media"]
    reels = [p for p in posts if p.get("media_product_type") == "REELS"]
    return {"username": found.get("username", username), "followers": found.get("followers_count"), "posts": len(posts),
            "reels": len(reels), "reels_with_views": sum(p.get("view_count") is not None for p in reels)}


def status():
    try:
        return {"connected": True, "username": _account(_token()).get("username", "")}
    except (NotConnected, MetaError) as e:
        return {"connected": False, "reason": str(e)}
    except OSError:
        return {"connected": False, "reason": "Couldn't reach Meta"}
