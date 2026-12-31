"""My channel: your own videos through the same outlier formula, joined with private
YouTube Analytics (CTR, AVD, subs gained), plus an audience profile:
what viewers search, where they come from, which channels' videos send them to you,
and who they are.

Needs the Google sign-in (youtube_auth). Data API calls (your video list, titles of the
videos that send you traffic) use the API key and cost ~10 units; Analytics has its own quota.
"""
import csv
import io
import statistics
import urllib.error
from datetime import date, datetime, timedelta, timezone

from . import discover
from . import outlier_filter as of
from . import youtube_auth as ya

REPORTS = "https://youtubeanalytics.googleapis.com/v2/reports"
REPORTING = "https://youtubereporting.googleapis.com/v1"
REACH_REPORT = "channel_reach_basic_a1"
PROFILE_DAYS = 90      # window for search terms, traffic and audience
SINCE = "2015-01-01"   # before the channel existed, so per-video stats are lifetime


def report(start, end, metrics, **params):
    r = ya.get(REPORTS, ids="channel==MINE", startDate=start, endDate=end, metrics=metrics, **params)
    names = [h["name"] for h in r["columnHeaders"]]
    return [dict(zip(names, row)) for row in r.get("rows", [])]


def per_video_stats(end):
    rows = report(SINCE, end, "views,engagedViews,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained",
                  dimensions="video", sort="-views", maxResults=200)
    return {r["video"]: r for r in rows}


def reach_stats(progress=lambda msg, frac=None: None, saved=None):
    """Impressions and CTR per video. The Analytics API doesn't offer them, so they come from
    the Reporting API's daily 'channel_reach_basic_a1' files. The first refresh creates the
    report job; YouTube then publishes a file per day (first one within ~48 hours).
    Returns ({video_id: {"impressions", "clicks"}}, first_date, last_date, {date: [impressions, clicks]}),
    or empty values before the first file exists.
    `saved` ({date: {"created", "videos": {video_id: [impressions, clicks]}}}) holds the days already
    downloaded. It's filled in as files arrive, so only new or re-issued days are fetched (~3 s each),
    and days stay counted after YouTube deletes their file.
    `progress` is called before each download, which is where a Stop takes effect."""
    saved = {} if saved is None else saved
    jobs = ya.get(REPORTING + "/jobs").get("jobs", [])
    job = next((j for j in jobs if j["reportTypeId"] == REACH_REPORT), None)
    if not job:
        ya.post(REPORTING + "/jobs", {"reportTypeId": REACH_REPORT, "name": "Outlier Lab reach"})
        return {}, None, None, {}
    reports = ya.get(REPORTING + f"/jobs/{job['id']}/reports", pageSize=500).get("reports", [])
    # YouTube can re-issue a day's file (e.g. after a correction); keep only the newest per day
    latest = {}
    for rep in reports:
        day = rep["startTime"][:10]
        if day not in latest or rep["createTime"] > latest[day]["createTime"]:
            latest[day] = rep
    new = [(day, rep) for day, rep in sorted(latest.items()) if saved.get(day, {}).get("created") != rep["createTime"]]
    for n, (day, rep) in enumerate(new):
        progress(f"My channel: ctr (report file {n + 1} of {len(new)})", n / len(new))
        videos = {}
        for r in csv.DictReader(io.StringIO(ya.download(rep["downloadUrl"]))):
            impressions = float(r.get("video_thumbnail_impressions") or 0)
            v = videos.setdefault(r["video_id"], [0, 0])
            v[0] += impressions
            v[1] += impressions * float(r.get("video_thumbnail_impressions_ctr") or 0)  # ctr is a ratio
        saved[day] = {"created": rep["createTime"], "videos": videos}
    per_video, daily = {}, {}
    for day in sorted(saved):
        d = daily.setdefault(day, [0, 0])
        for vid, (impressions, clicks) in saved[day]["videos"].items():
            v = per_video.setdefault(vid, {"impressions": 0, "clicks": 0})
            v["impressions"] += impressions
            v["clicks"] += clicks
            d[0] += impressions
            d[1] += clicks
    days = sorted(daily)
    return per_video, (days[0] if days else None), (days[-1] if days else None), daily


# Plain "views" changed meaning on 24 Aug 2026: a view now counts from the first frame, autoplay
# included, which roughly doubled this channel's count. Engaged views (people who stayed past the
# first seconds) are what AVD and retention are measured on, so everything here uses them.
ev = lambda v: v.get("engaged_views") or v["views"]


def score_own(longform):
    """score = engaged views ÷ the median engaged views of your earlier videos
    (of.median_score, the scout's window rules).
    score_public = the same on plain views: the only number competitors have, so the
    Competitors pages compare you on this one."""
    for v in longform:
        v["score_public"], _, _ = of.median_score(v, longform)
        # No engaged views yet (Analytics lags a day or two): leave it unscored rather than
        # judge plain views, which run about 2x high since the change
        if v.get("engaged_views"):
            v["score"], v["baseline"], v["baseline_n"] = of.median_score(v, longform, ev)
        else:
            v["score"], v["baseline"], v["baseline_n"] = 0, 0, len(of.baseline_pool(v, longform))


def my_videos(channel_id, key, end):
    """Every upload; long-form ones joined with Analytics and scored with score_own()."""
    _, _, vids = of.channel_videos(channel_id, key, need_before="1970-01-01T00:00:00+00:00")
    longform = [v for v in vids if v["seconds"] > of.SHORTS_MAX_SECONDS]
    stats = per_video_stats(end)
    for v in longform:
        a = stats.get(v["id"], {})
        v.update(
            engaged_views=a.get("engagedViews"),
            avd=a.get("averageViewDuration"),
            avd_pct=a.get("averageViewPercentage"),
            subs_gained=a.get("subscribersGained"),
            watch_minutes=a.get("estimatedMinutesWatched"),
        )
    score_own(longform)
    return longform, len(vids) - len(longform)


def suggested_from(start, end, key):
    """Other creators' videos that send viewers to you, grouped by channel: a direct
    read on what your audience also watches."""
    rows = report(start, end, "views", dimensions="insightTrafficSourceDetail",
                  filters="insightTrafficSourceType==RELATED_VIDEO", sort="-views", maxResults=25)
    views = {r["insightTrafficSourceDetail"]: r["views"] for r in rows}
    videos = discover.video_details(views, key)
    names = discover.channel_info({v["channel_id"] for v in videos}, key)
    me = ya.my_channel()[0]
    channels = {}
    for v in videos:
        if v["channel_id"] == me:
            continue  # your own videos suggesting each other
        title, subs = names.get(v["channel_id"], ("(hidden)", 0))
        c = channels.setdefault(v["channel_id"], {"channel_id": v["channel_id"], "title": title,
                                                  "subscribers": subs, "views": 0, "videos": []})
        c["views"] += views.get(v["id"], 0)
        c["videos"].append({"id": v["id"], "title": v["title"], "views_sent": views.get(v["id"], 0)})
    return sorted(channels.values(), key=lambda c: -c["views"])


# Sections refresh independently (each has its own button on the board); a browser reload
# refreshes them all. Order matters: "videos" rebuilds the list that "ctr" fills in.
SECTIONS = ("pulse", "trend", "videos", "ctr", "search_terms", "traffic", "suggested_from", "audience")
# Rough relative time per section, for the progress bar (the others count as 1).
# "ctr" is worked out per run: about 1 for each day of report files still to download
SECTION_WEIGHT = {"videos": 3, "suggested_from": 2}


def ctr_weight(saved):
    if not saved:
        return 60  # the first refresh downloads every file YouTube still has
    return max(1, min(60, (date.today() - date.fromisoformat(max(saved))).days))


PULSE_DAYS = 28    # Pulse compares the last 28 days with the 28 before
TREND_DAYS = 90
PULSE_METRICS = "views,engagedViews,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost"


def build(key, progress=lambda msg, frac=None: None, sections=SECTIONS, previous=None, reach_saved=None):
    """Refresh `sections`, keeping everything else from `previous` (the last saved copy).
    `reach_saved`: the CTR days already downloaded, added to in place (see reach_stats)."""
    end_d = date.today() - timedelta(days=1)  # Analytics lags about a day
    end = end_d.isoformat()
    p_start = (end_d - timedelta(days=PROFILE_DAYS - 1)).isoformat()
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    cid, title, subs = ya.my_channel()
    out = dict(previous or {})
    out.update(channel_id=cid, title=title, subscribers=subs, bar=of.min_score_for(subs),
               profile_days=PROFILE_DAYS, updated=now)
    errors, stamps = dict(out.get("errors", {})), dict(out.get("section_updated", {}))

    def videos():
        old = {v["id"]: v for v in out.get("videos", [])}
        out["videos"], out["shorts"] = my_videos(cid, key, end)
        for v in out["videos"]:  # keep CTR until the ctr section is refreshed
            v["ctr"], v["impressions"] = old.get(v["id"], {}).get("ctr"), old.get(v["id"], {}).get("impressions")

    def ctr():
        reach, out["ctr_from"], out["ctr_to"], out["reach_daily"] = reach_stats(step, reach_saved)
        for v in out.get("videos", []):
            r = reach.get(v["id"])
            v["impressions"] = round(r["impressions"]) if r else None
            v["ctr"] = r["clicks"] / r["impressions"] * 100 if r and r["impressions"] else None

    def audience():
        out["age_gender"] = report(p_start, end, "viewerPercentage", dimensions="ageGroup,gender")
        out["countries"] = report(p_start, end, "views", dimensions="country", sort="-views", maxResults=8)

    def pulse():
        cur_start = end_d - timedelta(days=PULSE_DAYS - 1)
        prev_end = cur_start - timedelta(days=1)
        prev_start = prev_end - timedelta(days=PULSE_DAYS - 1)
        out["pulse"] = {
            "days": PULSE_DAYS, "from": cur_start.isoformat(), "to": end,
            "current": (report(cur_start.isoformat(), end, PULSE_METRICS) or [{}])[0],
            "previous": (report(prev_start.isoformat(), prev_end.isoformat(), PULSE_METRICS) or [{}])[0],
        }

    def trend():
        start = (end_d - timedelta(days=TREND_DAYS - 1)).isoformat()
        out["trend"] = report(start, end, "views,engagedViews,subscribersGained,subscribersLost", dimensions="day", sort="day")

    fetchers = {
        "pulse": pulse,
        "trend": trend,
        "videos": videos,
        "ctr": ctr,
        "search_terms": lambda: out.__setitem__("search_terms", report(
            p_start, end, "views", dimensions="insightTrafficSourceDetail",
            filters="insightTrafficSourceType==YT_SEARCH", sort="-views", maxResults=25)),
        "traffic": lambda: out.__setitem__("traffic", report(
            p_start, end, "views", dimensions="insightTrafficSourceType", sort="-views")),
        "suggested_from": lambda: out.__setitem__("suggested_from", suggested_from(p_start, end, key)),
        "audience": audience,
    }
    # One section failing (e.g. too little data) shouldn't sink the rest
    todo = [n for n in SECTIONS if n in sections]
    weights = {**SECTION_WEIGHT, "ctr": ctr_weight(reach_saved)}
    total, done = sum(weights.get(n, 1) for n in todo), 0
    for name in todo:
        weight = weights.get(name, 1)
        progress(f"My channel: {name.replace('_', ' ')}", done / total)
        # for slow sections: progress (and a chance to Stop) inside the section, within its slice of the bar
        step = lambda msg, frac=0, done=done, weight=weight: progress(msg, (done + weight * frac) / total)
        done += weight
        try:
            fetchers[name]()
            errors.pop(name, None)
            stamps[name] = now
        except Exception as e:
            errors[name] = str(e)
    out["errors"], out["section_updated"] = errors, stamps
    return out


def subs_counted():
    """The exact subscriber total as far as Analytics has counted (it runs 2-3 days behind), and the net
    change on each of the last 7 counted days. YouTube's own count is rounded down to 3 digits."""
    today = date.today()
    rows = report((today - timedelta(days=14)).isoformat(), today.isoformat(),
                  "subscribersGained,subscribersLost", dimensions="day", sort="day")
    if not rows:
        return {"counted": None, "through": None, "days": []}
    through = rows[-1]["day"]
    total = report(SINCE, through, "subscribersGained,subscribersLost")[0]
    return {"counted": total["subscribersGained"] - total["subscribersLost"], "through": through,
            "days": [[r["day"], r["subscribersGained"] - r["subscribersLost"]] for r in rows[-7:]]}


def retention(video_id, published=SINCE):
    """Audience retention curve for one of your videos: share of viewers still watching at
    each point (0 = start, 1 = end), plus how that compares with similar-length videos on
    YouTube (relativeRetentionPerformance: 0.5 = typical, higher = better).
    Starting the query at the publish date keeps it fast: from 2015 it can take 20-30 s."""
    end = (date.today() - timedelta(days=1)).isoformat()
    rows = report(published, end, "audienceWatchRatio,relativeRetentionPerformance",
                  dimensions="elapsedVideoTimeRatio", filters=f"video=={video_id}", sort="elapsedVideoTimeRatio")
    return [{"t": r["elapsedVideoTimeRatio"], "watching": r["audienceWatchRatio"],
             "relative": r["relativeRetentionPerformance"]} for r in rows]


# ---------- Video deep-dive ----------
LAUNCH_DAYS = 90   # the launch curve: views per day over a video's first 90 days


def _end():
    return date.today() - timedelta(days=1)


def launch_curve(video_id, published):
    """[day, views, subscribers gained, engaged views] per day over the first LAUNCH_DAYS days after publishing.
    Returns (rows, complete): complete once all LAUNCH_DAYS have passed, so it never changes again."""
    start = date.fromisoformat(published[:10])
    stop = min(start + timedelta(days=LAUNCH_DAYS - 1), _end())
    if stop < start:
        return [], False
    rows = report(start.isoformat(), stop.isoformat(), "views,subscribersGained,engagedViews",
                  dimensions="day", filters=f"video=={video_id}", sort="day")
    return [[r["day"], r["views"], r["subscribersGained"], r["engagedViews"]] for r in rows], stop - start >= timedelta(days=LAUNCH_DAYS - 1)


def recent_curve(video_id, days=90):
    """Views per day over the last `days` days: is the video still being found?"""
    end = _end()
    rows = report((end - timedelta(days=days - 1)).isoformat(), end.isoformat(), "views",
                  dimensions="day", filters=f"video=={video_id}", sort="day")
    return [[r["day"], r["views"]] for r in rows]


def video_traffic(video_id, published):
    """Lifetime views by traffic source for one video, plus the search terms that found it."""
    end, start = _end().isoformat(), published[:10]
    sources = report(start, end, "views", dimensions="insightTrafficSourceType",
                     filters=f"video=={video_id}", sort="-views")
    terms = report(start, end, "views", dimensions="insightTrafficSourceDetail",
                   filters=f"video=={video_id};insightTrafficSourceType==YT_SEARCH", sort="-views", maxResults=15)
    return {"sources": [[r["insightTrafficSourceType"], r["views"]] for r in sources],
            "terms": [[r["insightTrafficSourceDetail"], r["views"]] for r in terms]}


def hold_at(points, seconds, at=30):
    """Share of viewers still watching `at` seconds in, read off a retention curve (0-1)."""
    if not points or not seconds:
        return None
    t = min(1.0, at / seconds)
    before = [p for p in points if p["t"] <= t]
    after = [p for p in points if p["t"] >= t]
    if not before or not after:
        return None
    a, b = before[-1], after[0]
    if b["t"] == a["t"]:
        return a["watching"]
    return a["watching"] + (b["watching"] - a["watching"]) * (t - a["t"]) / (b["t"] - a["t"])
