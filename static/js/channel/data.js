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
  const sections = appState.scout.running && appState.scout.job === "my_channel" ? appState.scout.sections || [] : [];
  const busy = section === "all" ? sections.length > 1 : sections.includes(section);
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
const LENGTH_PEERS = 15;        // a video's retention bar = median of this many videos closest to it in length
const DIAG = {
  winner:    { label: "Winner", tip: "Clicks and holds above your own medians: make more like this" },
  repackage: { label: "Re-package", tip: "Holds better than your videos of similar length, but CTR is under your median: new thumbnail/title" },
  hook:      { label: "Fix the hook", tip: "CTR above your median, but it holds worse than your videos of similar length: tighten the opening" },
  low:       { label: "Low priority", tip: "Clearly under your CTR median and the retention of your videos of similar length" },
  inline:    { label: "In line", tip: "Close enough to your medians that the gap could be chance: nothing to fix" },
};
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0; };

// ---------- the stats, all on ENGAGED views ----------
// Plain "views" changed meaning on 24 Aug 2026 (a view now counts from the first frame, autoplay
// included) and roughly doubled this channel's count. AVD and retention are measured on engaged views,
// so every rate here uses them too.
const VIEW_COUNT_CHANGE = "2026-08-24";
const ev = x => x.engaged_views ?? x.views;
const subsPer1k = x => x.subs_gained != null && ev(x) ? x.subs_gained / ev(x) * 1000 : null;
const ctrOk = x => (x.impressions || 0) >= MIN_IMPRESSIONS ? x.ctr : null;
// Watch minutes per 1,000 impressions = CTR % × AVD minutes × 10. Joins the click and the watch:
// clickbait and a good video with a weak title both score low.
const watchPer1k = x => ctrOk(x) != null && x.avd != null ? ctrOk(x) * x.avd / 60 * 10 : null;
// % still watching at 30 seconds (from /api/mychannel/hold30). 50%+ = YouTube's "above typical intros".
let HOLD = null;
const hold30 = x => HOLD?.[x.id] ?? null;
async function loadHold30() {
  HOLD = {};   // stops a second load starting
  try { HOLD = await getJSON("/api/mychannel/hold30"); } catch { HOLD = { error: true }; }
  if (PAGE === "channel" || PAGE === "dash") renderMeView();
}
const holdReady = () => { if (!HOLD) loadHold30(); return HOLD && Object.keys(HOLD).length > 1; };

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
const vlink = id => `/channel#video/${id}`;
const medOf = (list, f) => { const a = list.map(f).filter(v => v != null && isFinite(v)); return a.length ? median(a) : null; };
const status = s => s == null ? ["–", ""] : s >= 70 ? ["Strong", "good"] : s >= 45 ? ["OK", "ok"] : ["Weak", "weak"];

// Topic clusters are stems matched inside titles (Thai has no spaces, so substrings).
const FIT_CLUSTERS = {
  "money & freelance": ["หาเงิน", "รายได้", "ฟรีแลนซ์", "freelance", "fastwork", "รวย", "เงิน", "money", "income",
    "side hustle", "งานออนไลน์", "อาชีพเสริม", "ลงทุน", "invest", "wealth", "rich", "business", "ธุรกิจ",
    "remote job", "tax", "20s", "อายุ 20", "agency"],
  "creator & personal brand": ["content", "คอนเทนต์", "youtube", "ยูทูบ", "creator", "personal brand", "แบรนด์",
    "brand", "funnel", "views", "viral", "editing", "film", "1-person", "one person", "คนเดียว", "audience"],
  "discipline & self-change": ["วินัย", "monk mode", "discipline", "consisten", "นิสัย", "habit", "เปลี่ยนตัวเอง",
    "เปลี่ยนชีวิต", "พัฒนาตัวเอง", "self improvement", "journal", "comfort zone", "มั่นใจ", "confiden",
    "reinvent", "future self", "quit", "ลาออก", "ตื่นเช้า", "grit", "unfair advantage"],
  "time & focus": ["บริหารเวลา", "เวลา", "time", "focus", "โฟกัส", "สมาธิ", "productiv", "deep work", "flow",
    "social media", "detox", "โซเชียล", "dopamine", "โดพามีน", "doomscroll"],
  "learning & systems": ["เรียน", "learn", "study", "studying", "อ่าน", "สมอง", "brain", "ระบบ", "system", "เป้าหมาย",
    "goal", "intelligence", "memory", "forget", "remember", "iq", "psychology", "จิตวิทยา", "notebook", "to do"],
};

// A video's topic: the FIT_CLUSTERS cluster whose stems its title matches most
function topicOf(title) {
  let best = null, n = 0;
  for (const [c, stems] of Object.entries(FIT_CLUSTERS)) {
    const k = stems.filter(w => title.toLowerCase().includes(w.toLowerCase())).length;
    if (k > n) { n = k; best = c; }
  }
  return best;
}

// Your own bars, not fixed ones: CTR against your median CTR, retention against your videos of
// similar length (longer videos always keep a smaller share, so one fixed % misjudges them).
function retBarFor(x) {
  const peers = (myChannel.videos || []).filter(v => v !== x && v.avd_pct != null)
    .sort((a, b) => Math.abs(a.seconds - x.seconds) - Math.abs(b.seconds - x.seconds)).slice(0, LENGTH_PEERS);
  return medOf(peers, v => v.avd_pct);
}

// Tags each judged video with a quadrant, its retention bar and its topic
function diagnose() {
  const vids = myChannel.videos || [];
  const ok = vids.filter(x => ctrOk(x) != null && x.avd_pct != null);
  const ctrBar = medOf(ok, x => x.ctr);
  for (const x of vids) {
    x.retBar = retBarFor(x);
    x.retRel = x.avd_pct != null && x.retBar ? x.avd_pct / x.retBar : null;   // 1.0 = as good as similar-length videos
    const judged = ok.includes(x);
    x.diag = !judged ? null : quadrantOf(x, ctrBar);
    x.topic = topicOf(x.title);
  }
  myChannel.ctrBar = ctrBar;
  return { ok, ctrBar };
}
// ---------- CTR benchmark (Job's bars): 5% OK · 10% Great · 15%+ Excellent ----------
// How good a CTR is. Which video to fix first still goes by your own median (quadrantOf).
const CTR_BENCHMARK = "5% OK · 10% great · 15%+ excellent";
function ctrLevel(v) {
  if (v == null) return ["–", ""];
  const shown = +v.toFixed(1);   // grade the number on screen, so "5.0%" is never Low
  return shown >= 15 ? ["Excellent", "good"] : shown >= 10 ? ["Great", "good"] : shown >= 5 ? ["OK", "ok"] : ["Low", "weak"];
}
const ctrScore = v => v == null ? null : lerp(v, [[2, 0], [5, 45], [10, 70], [15, 100]]);   // lines up with status(): OK from 45, good from 70

// ---------- noise: a gap only counts once it's bigger than chance ----------
// Retention within 10% of your similar-length videos (33% vs 35%) is noise.
// CTR: 10% of your median, or two standard errors at this video's impressions if wider
// (a CTR on 2K impressions wobbles far more than one on 50K).
const NOISE = 0.10;
const ctrBand = (x, bar) => Math.max(bar * NOISE, 2 * 100 * Math.sqrt((bar / 100) * (1 - bar / 100) / Math.max(1, x.impressions || 1)));
const ctrMiss = (x, bar = myChannel.ctrBar) => ctrOk(x) != null && bar != null && x.ctr < bar - ctrBand(x, bar);
const retMiss = x => x.retRel != null && x.retRel < 1 - NOISE;
const lowCtr = x => ctrMiss(x);
const lowRet = x => retMiss(x);

// Winner = at or above both medians. A clear miss on one side names the fix;
// anything else sits in the noise band around the medians: "In line"
function quadrantOf(x, bar) {
  const c = ctrMiss(x, bar), r = retMiss(x);
  if (c && r) return "low";
  if (c) return "repackage";
  if (r) return "hook";
  return x.ctr >= bar && x.retRel >= 1 ? "winner" : "inline";
}
// Per-video CTR only covers the days the reach report has files for; retention is lifetime
const ctrSince = () => myChannel.ctr_from ? `since ${shortDate(myChannel.ctr_from)}` : "";

// CTR over the newest `days` of report files, and the same span before it (null if not enough files)
function ctrWindows(days) {
  const dates = Object.keys(myChannel.reach_daily || {}).sort();
  const tot = list => list.reduce((a, d) => [a[0] + myChannel.reach_daily[d][0], a[1] + myChannel.reach_daily[d][1]], [0, 0]);
  const cur = dates.slice(-days), prev = dates.slice(-2 * days, -days), [ci, cc] = tot(cur), [pi, pc] = tot(prev);
  const full = prev.length >= days - 3;   // a day or two of missing report files still compares fairly
  return { cur: ci ? cc / ci * 100 : null, prev: full && pi ? pc / pi * 100 : null, impr: ci || null, imprPrev: full ? pi : null,
    days: cur.length, from: cur[0], to: cur[cur.length - 1] };
}

function tile(label, value, delta, upIsGood, note, cls = "", tip = "") {
  let d = "";
  if (delta != null && isFinite(delta)) {
    const good = Math.abs(delta) < 1 ? null : (delta > 0) === upIsGood;
    d = `<span class="delta ${good == null ? "" : good ? "up" : "down"}">${delta > 0 ? "▲" : delta < 0 ? "▼" : "•"} ${Math.abs(delta).toFixed(0)}%</span>`;
  }
  return `<div class="kpi ${cls}"><span>${label}${tip ? " " + info(tip) : ""}</span><b>${value}</b>${d}${note ? `<small>${note}</small>` : ""}</div>`;
}

function renderPulse() {
  const p = myChannel.pulse; if (!p) return unavailable("pulse");
  const c = p.current || {}, q = p.previous || {};
  const net = (c.subscribersGained || 0) - (c.subscribersLost || 0), netPrev = (q.subscribersGained || 0) - (q.subscribersLost || 0);
  const ctr = ctrWindows(p.days);
  return `<div class="kpis five">
    ${tile("Engaged views", fmt(c.engagedViews ?? c.views), pctDelta(c.engagedViews ?? c.views, q.engagedViews ?? q.views), true,
      c.engagedViews != null ? `${fmt(c.views)} plain views` : "", "t-sky", "People who stayed past the first seconds.")}
    ${tile("Watch hours", fmt((c.estimatedMinutesWatched || 0) / 60), pctDelta(c.estimatedMinutesWatched, q.estimatedMinutesWatched), true, "", "t-lemon", "Total time people spent watching.")}
    ${tile("Avg view duration", mmss(c.averageViewDuration), pctDelta(c.averageViewDuration, q.averageViewDuration), true, "", "t-gold", "How long the average view lasts.")}
    ${tile("Net subscribers", (net >= 0 ? "+" : "") + fmt(net), pctDelta(net, netPrev), true, `+${fmt(c.subscribersGained)} / −${fmt(c.subscribersLost)}`, "t-deep", "Subscribers gained minus subscribers lost.")}
    ${tile("Thumbnail CTR", ctr.cur != null ? ctr.cur.toFixed(1) + "%" : "–", ctr.prev != null ? pctDelta(ctr.cur, ctr.prev) : null, true,
      ctr.from ? ctrLevel(ctr.cur)[0] : "waiting for reports", "t-sky",
      ctr.from ? `The share of impressions that got a click, ${shortDate(ctr.from)} – ${shortDate(ctr.to)}. ${CTR_BENCHMARK}.` : "")}
  </div>`;
}
