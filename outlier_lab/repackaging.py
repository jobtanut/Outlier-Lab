"""Repackaging: notices when one of your videos gets a new title or thumbnail, then judges
whether its CTR moved.

Every refresh compares titles and thumbnails with the last saved copy (find_changes). A change is
judged on the daily reach reports my_channel already downloads (judge): up to 28 days before against
up to 28 days after, adjusted for how the rest of the channel's CTR moved over the same days.

This is before-and-after, not an A/B test, so a verdict is "likely", never proof.
"""
import hashlib
import math
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

WINDOW = 28          # days compared on each side of a change
SETTLE_DAYS = 7      # a video's first week is mostly subscribers, so its CTR isn't a fair "before"
MIN_AFTER_DAYS = 7   # covers every weekday once before any verdict
MIN_CLICKS = 20      # clicks expected after the change before a verdict is tried
Z = 1.96             # how far past chance a move has to be
# CTR wanders even when nothing was changed: about 12% more than sampling explains, measured on this
# channel's unchanged videos (Nov-Dec 2026). Even so, about 1 in 10 verdicts on untouched videos was a false
# better/worse, mostly from a few videos whose CTR moved on its own. A higher DRIFT didn't lower that.
DRIFT = 0.12
# A wider audience clicks less, a shrinking one leaves the fans. So "worse" while the daily impressions grew
# this many times over, or "better" while they shrank as much, is the audience changing, not the packaging.
REACH_JUMP = 3
TARGET_LIFT = 1.5    # "needed" figures ask: how long until a 50% lift would show?


def today():
    """The reach reports run on Pacific days; winter time, so at most an hour out in summer."""
    return (datetime.now(timezone.utc) - timedelta(hours=8)).date().isoformat()


def shift(day, n):
    return (date.fromisoformat(day) + timedelta(days=n)).isoformat()


# ---------- noticing changes ----------
def thumbnail(video_id):
    """(image bytes, YouTube's version tag), or None when it can't be read."""
    try:
        with urllib.request.urlopen(f"https://i.ytimg.com/vi/{video_id}/mqdefault.jpg", timeout=20) as r:
            return r.read(), (r.headers.get("ETag") or "").strip('"')
    except OSError:
        return None


def snapshot(videos, folder, seen):
    """{video_id: {"title", "thumb", "tag"}} as things are now; images are saved in `folder`, so the
    old one is still there after you replace it. A thumbnail only counts as new when both the picture
    and YouTube's version tag differ, so YouTube re-compressing a file isn't mistaken for an edit."""
    folder.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(6) as pool:
        images = list(pool.map(lambda v: thumbnail(v["id"]), videos))
    now = {}
    for v, image in zip(videos, images):
        old = seen.get(v["id"], {})
        now[v["id"]] = item = {"title": v["title"], "thumb": old.get("thumb"), "tag": old.get("tag")}
        if not image:
            continue
        data, tag = image
        name = hashlib.md5(data).hexdigest()[:12]
        if not old.get("thumb") or (name != old["thumb"] and tag != old.get("tag")):
            (folder / f"{v['id']}-{name}.jpg").write_bytes(data)
            item.update(thumb=name, tag=tag)
    return now


def find_changes(seen, now):
    """Videos whose title or thumbnail differs between two snapshots. New uploads aren't changes."""
    out = []
    for vid, n in now.items():
        o = seen.get(vid)
        if not o:
            continue
        title = o["title"] != n["title"]
        thumb = bool(o.get("thumb")) and o["thumb"] != n["thumb"]
        if title or thumb:
            out.append({"video_id": vid, "what": "both" if title and thumb else "title" if title else "thumbnail",
                        "old_title": o["title"], "new_title": n["title"],
                        "old_thumb": o.get("thumb"), "new_thumb": n["thumb"]})
    return out


# ---------- judging them ----------
def _total(reach, vid, days):
    impressions = clicks = 0
    for d in days:
        i, c = reach[d]["videos"].get(vid, (0, 0))
        impressions += i
        clicks += c
    return impressions, clicks


def _channel_move(reach, before, after, skip, published):
    """How CTR moved on your other videos over the same days: (ratio, variance of its log). Each video is
    compared with itself, so a shift in which videos get shown doesn't count. (1, 0) with too little data."""
    expected = got = had = 0
    for vid, day in published.items():
        if vid in skip or shift(day, SETTLE_DAYS) > before[0]:
            continue
        bi, bc = _total(reach, vid, before)
        ai, ac = _total(reach, vid, after)
        if bi >= 200:
            expected += ai * bc / bi
            got += ac
            had += bc
    return (got / expected, 1 / got + 1 / had) if expected >= 50 and got and had else (1, 0)


def _needed(expected_ctr, before_clicks, move_var):
    """Impressions after the change at which a 50% lift would show. None: never, the 'before' is too thin."""
    if not before_clicks or not expected_ctr:
        return None
    room = (math.log(TARGET_LIFT) / Z) ** 2 - DRIFT ** 2 - 1 / before_clicks - move_var
    return max(1 / room, MIN_CLICKS) / (expected_ctr * TARGET_LIFT) if room > 0 else None


def judge(change, changes, reach, published):
    """The verdict on one change: {"verdict", "before", "after", "lift", "low", "high", ...}.
    `changes`: every logged change (another change to the same video cuts the window short).
    `published`: {video_id: day} for your long-form videos."""
    vid, since, on = change["video_id"], change["since"], change["changed_on"]
    own = [c for c in changes if c["video_id"] == vid and c["id"] != change["id"]]
    earlier = [c["changed_on"] for c in own if (c["changed_on"], c["id"]) < (on, change["id"])]
    later = [c["since"] for c in own if (c["changed_on"], c["id"]) > (on, change["id"])]
    start = max([shift(published.get(vid, "2000-01-01"), SETTLE_DAYS)] + [shift(d, 1) for d in earlier])
    stop = min([shift(on, WINDOW + 1)] + later)
    days = sorted(reach)
    before = [d for d in days if max(start, shift(since, -WINDOW)) <= d < since]
    after = [d for d in days if on < d < stop]
    done = bool(days) and (bool(later) or days[-1] >= shift(on, WINDOW))
    bi, bc = _total(reach, vid, before)
    ai, ac = _total(reach, vid, after)
    out = {"before": {"days": len(before), "impressions": round(bi), "ctr": bc / bi * 100 if bi else None},
           "after": {"days": len(after), "impressions": round(ai), "ctr": ac / ai * 100 if ai else None},
           "done": done, "lift": None, "low": None, "high": None, "channel": None, "needed": None, "wait": None}
    if not before or not bc:
        return {**out, "verdict": "unknown", "why": "No fair “before” to compare with: too few reports or impressions from before the change."}
    move, move_var = 1, 0
    if after:
        skip = {vid} | {c["video_id"] for c in changes if before[0] <= c["changed_on"] and c["since"] <= after[-1]}
        move, move_var = _channel_move(reach, before, after, skip, published)
    expected = bc / bi * move
    out["channel"] = (move - 1) * 100
    needed = _needed(expected, bc, move_var)
    if needed is not None:
        out["needed"] = max(0, round(needed - ai))
        rate = ai / len(after) if after else bi / len(before)
        out["wait"] = max(MIN_AFTER_DAYS - len(after), math.ceil(out["needed"] / rate) if rate else 999, 0)
    if ai:
        gap = math.log((ac + .5) / (ai * expected + .5))
        spread = Z * math.sqrt(1 / bc + 1 / (ac + .5) + move_var + DRIFT ** 2)
        out.update(lift=(math.exp(gap) - 1) * 100, low=(math.exp(gap - spread) - 1) * 100, high=(math.exp(gap + spread) - 1) * 100)
    if len(after) >= MIN_AFTER_DAYS and ai * expected >= MIN_CLICKS and abs(gap) >= spread:
        reach_move = (ai / len(after)) / (bi / len(before))
        if (gap < 0 and reach_move >= REACH_JUMP) or (gap > 0 and reach_move <= 1 / REACH_JUMP):
            how = f"{reach_move:.0f} times as often" if gap < 0 else f"{1 / reach_move:.0f} times less often"
            return {**out, "verdict": "unknown", "why": f"CTR moved, but YouTube also showed the video {how}, to a different mix of people. That alone can move CTR."}
        return {**out, "verdict": "better" if gap > 0 else "worse", "why": ""}
    if len(after) >= MIN_AFTER_DAYS and out["needed"] == 0:
        return {**out, "verdict": "same", "why": "A 50% lift would have shown by now. Anything smaller is hard to tell from normal drift."}
    if done or needed is None:
        return {**out, "verdict": "unknown", "why": "Not enough impressions to tell."}
    return {**out, "verdict": "early", "why": ""}


def outlook(reach, published, busy):
    """{video_id: {"per_day", "ctr", "wait"}}: if you repackaged this video today, the days until a 50% lift
    would show (None: more than the 28 days we compare). `busy`: videos with a change still being judged."""
    days = sorted(reach)[-WINDOW:]
    out = {}
    for vid, day in published.items():
        mine = [d for d in days if d >= shift(day, SETTLE_DAYS)]
        i, c = _total(reach, vid, mine)
        if vid in busy or not i:
            continue
        needed, rate = _needed(c / i, c, 0), i / len(mine)
        wait = max(MIN_AFTER_DAYS, math.ceil(needed / rate)) if needed else None
        out[vid] = {"per_day": rate, "ctr": c / i * 100, "wait": wait if wait and wait <= WINDOW else None}
    return out
