// Your channel's data (myChannel) and the maths every channel page shares: medians, topics, CTR windows, stat tiles.


// --- My channel view: your own outliers + Studio stats + audience profile ---
let myChannel = null;
const TRAFFIC = { SUBSCRIBER: "Browse & home", YT_SEARCH: "YouTube search", RELATED_VIDEO: "Suggested videos",
  YT_OTHER_PAGE: "Other YouTube pages", YT_CHANNEL: "Your channel page", NO_LINK_OTHER: "Direct / unknown",
  END_SCREEN: "End screens", PLAYLIST: "Playlists", EXT_URL: "External sites", NOTIFICATION: "Notifications",
  HASHTAGS: "Hashtags", SHORTS: "Shorts feed", YT_PLAYLIST_PAGE: "Playlist pages", ANNOTATION: "Cards" };
const mmss = s => s == null ? "–" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const countryName = c => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(c); } catch { return c; } };

async function loadMe() {
  try { myChannel = await (await fetch("/api/mychannel")).json(); } catch { myChannel = {}; }
  buildFit();
  render();
  if (view === "video" && openVideoId && deepDive?.id !== openVideoId) loadDeep(openVideoId);
}

function bars(rows, label, value, show = fmt) {
  const max = Math.max(1, ...rows.map(value));
  return rows.map(r => `<div class="brow"><span class="blabel" title="${esc(label(r))}">${esc(label(r))}</span>
    <span class="btrack"><i style="width:${(value(r) / max * 100).toFixed(1)}%"></i></span>
    <span class="bval">${show(value(r))}</span></div>`).join("");
}
const unavailable = part => `<p class="hint">Not available${myChannel.errors?.[part] ? ": " + esc(myChannel.errors[part].slice(0, 120)) : ""}</p>`;

// Per-section refresh button; spins while that section is refreshing
function rb(section, label = "") {
  const busy = appState.scout.running && appState.scout.job === "my_channel" && (appState.scout.sections || []).includes(section);
  const when = myChannel.section_updated?.[section];
  return `<button class="rbtn ${busy ? "busy" : ""}" data-me-refresh="${section}" ${appState.scout.running ? "disabled" : ""}
    title="Refresh${label ? " " + label : " this section"}${when ? " · updated " + new Date(when).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : ""}">
    <span>↻</span>${label ? " " + label : ""}</button>`;
}

// ---------- My channel: Overview · Videos · Video page · Audience ----------
// Charts are hand-built SVG sized to their box; each has a hover tooltip (#chartTip).
let retention = null;                 // retention curve for the open video {id, points} | {loading} | {error}
let deepDive = null;                // video page data from /api/mychannel/video | {id, loading} | {id, error}
let vidTopic = "";              // Videos page: topic filter
const MIN_IMPRESSIONS = 300;    // below this a video's CTR is too noisy to judge
const CTR_GOOD = 5;             // CTR (%) a video needs to count as clicking well
const RET_GOOD = 40;            // retention (% of the video watched) a video needs to count as holding viewers
const DIAG = {
  winner:    { label: "Winner", tip: "Clicks and holds: make more like this" },
  repackage: { label: "Re-package", tip: "40%+ retention but CTR under 5%: new thumbnail/title" },
  hook:      { label: "Fix the hook", tip: "5%+ CTR but retention under 40%: tighten the opening" },
  low:       { label: "Low priority", tip: "CTR under 5% and retention under 40%" },
};
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0; };
const subsPer1k = x => x.subs_gained != null && x.views ? x.subs_gained / x.views * 1000 : null;
const niceMax = v => { if (!(v > 0)) return 1; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 5, 10].map(m => m * p).find(m => m >= v); };
const shortDate = d => new Date(d + "T00:00:00").toLocaleDateString([], { day: "numeric", month: "short" });
const pctDelta = (cur, prev) => prev ? (cur - prev) / prev * 100 : null;
const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));
const lerp = (v, pts) => {  // piecewise-linear map through [[x, y], ...]
  if (v <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (v <= pts[i][0]) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + (y1 - y0) * (v - x0) / (x1 - x0);
  }
  return pts[pts.length - 1][1];
};
const byNewest = (a, b) => new Date(b.published_at || b.published) - new Date(a.published_at || a.published);
const vlink = id => `#video/${id}`;
const medOf = (list, f) => { const a = list.map(f).filter(v => v != null && isFinite(v)); return a.length ? median(a) : null; };
const status = s => s == null ? ["–", ""] : s >= 70 ? ["Strong", "good"] : s >= 45 ? ["OK", "ok"] : ["Weak", "weak"];

// A video's topic: the FIT_CLUSTERS cluster whose stems its title matches most
function topicOf(title) {
  let best = null, n = 0;
  for (const [c, stems] of Object.entries(FIT_CLUSTERS)) {
    const k = stems.filter(w => title.toLowerCase().includes(w.toLowerCase())).length;
    if (k > n) { n = k; best = c; }
  }
  return best;
}

// Videos with enough impressions to judge, tagged by quadrant: CTR against 5%, retention against 40%
function diagnose() {
  const ok = (myChannel.videos || []).filter(x => x.ctr != null && x.avd_pct != null && (x.impressions || 0) >= MIN_IMPRESSIONS);
  const medCtr = CTR_GOOD, medRet = RET_GOOD;
  for (const x of myChannel.videos || []) {
    const judged = ok.includes(x);
    x.diag = !judged ? null : x.ctr >= medCtr ? (x.avd_pct >= medRet ? "winner" : "hook") : (x.avd_pct >= medRet ? "repackage" : "low");
    x.topic = topicOf(x.title);
  }
  return { ok, medCtr, medRet };
}

// CTR over the newest `days` of report files, and the same span before it (null if not enough files)
function ctrWindows(days) {
  const dates = Object.keys(myChannel.reach_daily || {}).sort();
  const sum = list => { const [i, c] = list.reduce((a, d) => [a[0] + myChannel.reach_daily[d][0], a[1] + myChannel.reach_daily[d][1]], [0, 0]); return i ? c / i * 100 : null; };
  const cur = dates.slice(-days), prev = dates.slice(-2 * days, -days);
  return { cur: sum(cur), prev: prev.length === days ? sum(prev) : null, from: cur[0], to: cur[cur.length - 1] };
}

function tile(label, value, delta, upIsGood, note, cls = "") {
  let d = "";
  if (delta != null && isFinite(delta)) {
    const good = Math.abs(delta) < 1 ? null : (delta > 0) === upIsGood;
    d = `<span class="delta ${good == null ? "" : good ? "up" : "down"}">${delta > 0 ? "▲" : delta < 0 ? "▼" : "•"} ${Math.abs(delta).toFixed(0)}%</span>`;
  }
  return `<div class="kpi ${cls}"><span>${label}</span><b>${value}</b>${d}${note ? `<small>${note}</small>` : ""}</div>`;
}

function renderPulse() {
  const p = myChannel.pulse; if (!p) return unavailable("pulse");
  const c = p.current || {}, q = p.previous || {};
  const net = (c.subscribersGained || 0) - (c.subscribersLost || 0), netPrev = (q.subscribersGained || 0) - (q.subscribersLost || 0);
  const ctr = ctrWindows(p.days);
  return `<div class="kpis five">
    ${tile("Views", fmt(c.views), pctDelta(c.views, q.views), true, "", "t-sky")}
    ${tile("Watch hours", fmt((c.estimatedMinutesWatched || 0) / 60), pctDelta(c.estimatedMinutesWatched, q.estimatedMinutesWatched), true, "", "t-lemon")}
    ${tile("Avg view duration", mmss(c.averageViewDuration), pctDelta(c.averageViewDuration, q.averageViewDuration), true, "", "t-gold")}
    ${tile("Net subscribers", (net >= 0 ? "+" : "") + fmt(net), pctDelta(net, netPrev), true, `+${fmt(c.subscribersGained)} / −${fmt(c.subscribersLost)}`, "t-deep")}
    ${tile("Thumbnail CTR", ctr.cur != null ? ctr.cur.toFixed(1) + "%" : "–", ctr.prev != null ? pctDelta(ctr.cur, ctr.prev) : null, true,
      ctr.from ? `${shortDate(ctr.from)} – ${shortDate(ctr.to)}` : "waiting for reports", "t-sky")}
  </div>`;
}
