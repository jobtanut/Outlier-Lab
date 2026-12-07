"""Topic search: find outliers from channels that aren't on the watchlist.

Two stages, so search finds pass the same gate as competitor videos:

  1. Pre-filter (cheap, from search data): long-form, 7..lookback days old,
     views >= BREAKOUT_VIEWS_PER_SUB x the channel's subscribers.
     Searches ask YouTube for medium-length videos (4-20 min) only, so results
     aren't spent on Shorts we would throw away.
  2. Real gate: work out that channel's same-period average (outlier_filter.score_channel)
     and keep the video only if it passes its bar (3x / 5x / 10x by channel size).
"""
import re
from datetime import datetime, timedelta, timezone

from . import outlier_filter as of

SEARCH_RESULTS = 50  # a search costs 100 units whether it returns 25 or 50
# Searches only ask for videos published in the last SEARCH_DAYS. Over the full lookback the
# "most viewed" top 25 barely changes between runs, so repeat runs paid 100 units a keyword to
# re-find the same cards; a short rolling window shows fresh videos each run instead.
# 21 days, because videos under MIN_AGE_DAYS (7) can't be judged yet: this leaves two weeks
# of judgeable videos per run.
SEARCH_DAYS = 21
# 1x (not 2x): a 1-3 week old video with views equal to its channel's subscribers is already
# a strong sign; 2x let almost nothing through to the real check.
BREAKOUT_VIEWS_PER_SUB = 1.0
# Titles in scripts the audience can't read (Indic, Arabic, CJK, Cyrillic, Korean): same ranges as
# FIT_FOREIGN in static/index.html. Dropped before the paid baseline check; they were never promoted.
FOREIGN_SCRIPT = re.compile("[\u0900-\u0DFF\u0600-\u06FF\u3040-\u30FF\u4E00-\u9FFF\u0400-\u04FF\uAC00-\uD7AF]")
MAX_CANDIDATE_CHANNELS = 40  # caps stage-2 quota (~2-12 units per channel)


def search(term, lang, key, lookback):
    after = (datetime.now(timezone.utc) - timedelta(days=min(lookback, SEARCH_DAYS))).strftime("%Y-%m-%dT%H:%M:%SZ")
    params = {"part": "snippet", "type": "video", "q": term, "order": "viewCount",
              "publishedAfter": after, "maxResults": SEARCH_RESULTS, "videoDuration": "medium"}
    if lang == "TH":
        params.update(regionCode="TH", relevanceLanguage="th")
    else:
        params.update(relevanceLanguage="en")
    return [i["id"]["videoId"] for i in of.get("search", key, **params).get("items", [])]


def batched(ids, n=50):
    ids = list(ids)
    return [ids[i:i + n] for i in range(0, len(ids), n)]


def video_details(ids, key):
    out = []
    for chunk in batched(ids):
        items = of.get("videos", key, part="snippet,statistics,contentDetails", id=",".join(chunk))["items"]
        out += [of.parse_video(v) for v in items]
    return out


def channel_info(ids, key):
    """{channel_id: (title, subscribers)}; channels with hidden counts are left out."""
    out = {}
    for chunk in batched(ids):
        for c in of.get("channels", key, part="snippet,statistics", id=",".join(chunk))["items"]:
            if not c["statistics"].get("hiddenSubscriberCount"):
                out[c["id"]] = (c["snippet"]["title"], int(c["statistics"].get("subscriberCount", 0)))
    return out


def find_candidates(keywords, key, lookback, skip_channels, progress=lambda msg, frac=None: None, stats=None):
    """Stage 1. keywords: [(term, lang)]. Returns {video_id: video dict + keyword/channel info}.
    `stats` (a dict) gets the funnel counts: results, judged (long-form, old enough), checked."""
    found = {}
    for i, (term, lang) in enumerate(keywords, 1):
        progress(f"Searching “{term}” ({i}/{len(keywords)})", 0.5 * (i - 1) / len(keywords))
        for vid in search(term, lang, key, lookback):
            found.setdefault(vid, term)
    videos = [v for v in video_details(found, key)
              if v["channel_id"] not in skip_channels
              and v["seconds"] > of.SHORTS_MAX_SECONDS
              and not FOREIGN_SCRIPT.search(v["title"])
              and of.MIN_AGE_DAYS <= v["age_days"] <= lookback]
    channels = channel_info({v["channel_id"] for v in videos}, key)
    candidates = {}
    for v in videos:
        if v["channel_id"] not in channels:
            continue
        title, subs = channels[v["channel_id"]]
        if subs and v["views"] >= BREAKOUT_VIEWS_PER_SUB * subs:
            candidates[v["id"]] = {**v, "keyword": found[v["id"]], "channel_title": title, "subscribers": subs}
    if stats is not None:
        stats.update(results=len(found), judged=len(videos), checked=len(candidates))
    return candidates


def gate_candidates(candidates, key, lookback, progress=lambda msg, frac=None: None):
    """Stage 2. Yields (channel_result, passed_video_with_keyword) using each channel's real baseline."""
    by_channel = {}
    for c in candidates.values():
        by_channel.setdefault(c["channel_id"], []).append(c)
    # Strongest pre-filter ratio first, so the cap drops the weakest channels
    ranked = sorted(by_channel, key=lambda ch: max(c["views"] / c["subscribers"] for c in by_channel[ch]), reverse=True)
    for i, ch in enumerate(ranked[:MAX_CANDIDATE_CHANNELS], 1):
        n = min(len(ranked), MAX_CANDIDATE_CHANNELS)
        progress(f"Checking baseline for {by_channel[ch][0]['channel_title']} ({i}/{n})", 0.5 + 0.5 * (i - 1) / n)
        r = of.score_channel(ch, key, lookback)
        passed = {v["id"]: v for v in r["passed"]}
        for c in by_channel[ch]:
            if c["id"] in passed:
                yield r, {**passed[c["id"]], "keyword": c["keyword"]}
        if not any(c["id"] in passed for c in by_channel[ch]):
            yield r, None  # still record the channel's baseline
