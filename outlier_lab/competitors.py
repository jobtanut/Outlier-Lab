"""Competitor channels: public stats plus recent long-form uploads, each video scored
against the median of that channel's earlier uploads (of.median_score), the same
maths as your own score_public, so the Competitors pages compare like with like.

Only public data is available for other channels: views, upload dates and lengths.
No CTR, retention or subscriber numbers per video."""
from datetime import datetime, timedelta, timezone

from . import outlier_filter as of

RECENT_DAYS = 120   # how far back "recent videos" go


def channel_report(channel_id, key):
    ch = of.get("channels", key, part="snippet,statistics", id=channel_id)["items"][0]
    since = (datetime.now(timezone.utc) - timedelta(days=RECENT_DAYS)).isoformat()
    _, subs, videos = of.channel_videos(channel_id, key, need_before=since)

    longform = [v for v in videos if v["seconds"] > of.SHORTS_MAX_SECONDS]
    for v in longform:
        v["score"], v["baseline"], v["baseline_n"] = of.median_score(v, longform)
    recent = sorted((v for v in longform if v["published_at"] >= since),
                    key=lambda v: v["published_at"], reverse=True)
    shorts_recent = sum(1 for v in videos if v["seconds"] <= of.SHORTS_MAX_SECONDS and v["published_at"] >= since)

    thumbs = ch["snippet"].get("thumbnails", {})
    return {
        "id": channel_id,
        "title": ch["snippet"]["title"],
        "handle": ch["snippet"].get("customUrl"),
        "avatar": (thumbs.get("medium") or thumbs.get("default") or {}).get("url"),
        "subscribers": subs,
        "total_views": int(ch["statistics"].get("viewCount", 0)),
        "video_count": int(ch["statistics"].get("videoCount", 0)),
        "shorts_recent": shorts_recent,
        "videos": [{k: v[k] for k in ("id", "title", "published_at", "views", "seconds", "score", "baseline")}
                   for v in recent],
    }
