// Channel → Deep analysis (#channel/deep): patterns across all your long-form videos.
//   1. First 7 days of each video      4. Timing (day, hour, gap since the last upload)
//   2. Trends over time                5. Packaging (title and length patterns)
//   3. Topic performance
// "Score" = views ÷ your average at the time, so old and new videos compare fairly despite channel growth.

let firstWeek = null;   // {video_id: [views, subs, complete]} | {loading} | {error}

async function loadFirstWeek(fresh = false) {
  firstWeek = { loading: true };
  try { firstWeek = await getJSON(`/api/mychannel/firstweek${fresh ? "?fresh=1" : ""}`); }
  catch (e) { firstWeek = { error: e.message }; }
  if (view === "deep") renderMeView();
}

const week7 = v => { const w = firstWeek?.[v.id]; return w && w[2] ? w[0] : null; };   // complete weeks only
const ctrOk = v => (v.impressions || 0) >= MIN_IMPRESSIONS ? v.ctr : null;
const rollingMedian = (vals, k = 5) => vals.map((_, i) => { const w = vals.slice(Math.max(0, i - k + 1), i + 1).filter(v => v != null); return w.length >= 3 ? median(w) : null; });

function deepHTML() {
  if (!firstWeek) loadFirstWeek();
  const vids = [...myChannel.videos].sort((a, b) => -byNewest(a, b));   // oldest first
  const fwState = !firstWeek || firstWeek.loading ? `<p class="hint">Loading the first week of every video… (first time only, about 20 seconds)</p>`
    : firstWeek.error ? `<p class="hint">Not available: ${esc(firstWeek.error)}</p>` : "";
  return `${meHead()}
  <div class="box"><div class="box-h"><h2>First 7 days</h2><small>views in each video's first week, oldest → newest · dashed = running median of 5 · gold = best quarter · ↑ = taller than the chart</small>
      <span class="spacer"></span><button class="rbtn" data-fw-refresh><span>↻</span></button></div>
    ${fwState || `<div class="chart" id="fwChart"></div>${firstWeekSummary(vids)}`}</div>
  <div class="box"><div class="box-h"><h2>Trends over time</h2><small>per upload, running median of 5 · are you getting better?</small></div>
    <div class="r-two row">${TRENDS.map(t => `<div><div class="subhead">${t.name}</div><div class="chart" data-trend="${t.key}"></div></div>`).join("")}</div></div>
  <div class="box"><div class="box-h"><h2>Topic performance</h2><small>sorted by median score</small></div>
    ${patternTable(groupBy(vids, v => v.topic || "other"), { sort: true })}</div>
  <div class="row r-two">
    <div class="box"><div class="box-h"><h2>Packaging</h2><small>title and length patterns</small></div>${packagingHTML(vids)}</div>
    <div class="box"><div class="box-h"><h2>Timing</h2><small>your local time</small></div>${timingHTML(vids)}</div>
  </div>`;
}

// ---------- 1. first 7 days ----------
function firstWeekSummary(vids) {
  const withWeek = vids.filter(v => week7(v) != null);
  if (withWeek.length < 5) return "";
  const last5 = withWeek.slice(-5), before = withWeek.slice(-15, -5);
  const a = medOf(last5, week7), b = medOf(before, week7), best = [...withWeek].sort((x, y) => week7(y) - week7(x)).slice(0, 3);
  return `<div class="kpis four" style="margin-top:16px">
    ${tile("Median, last 5 uploads", fmt(a), pctDelta(a, b), true, `vs ${fmt(b)} for the 10 before`, "t-sky")}
    ${tile("Median, all videos", fmt(medOf(withWeek, week7)), null, true, `${withWeek.length} videos with a full first week`, "t-lemon")}
    ${tile("Subs in first week", fmt(medOf(last5, v => firstWeek[v.id][1])), null, true, "median, last 5 uploads", "t-gold")}
    <div class="kpi t-deep"><span>Best first weeks</span>${best.map(v => `<a class="link" href="${vlink(v.id)}">${fmt(week7(v))} · ${esc(v.title.slice(0, 34))}…</a>`).join("")}</div>
  </div>`;
}

function drawFirstWeek() {
  const vids = [...myChannel.videos].sort((a, b) => -byNewest(a, b)).filter(v => week7(v) != null);
  const vals = vids.map(week7), top = [...vals].sort((a, b) => b - a)[Math.floor(vals.length / 4)] ?? Infinity;
  barChart($("fwChart"), {
    label: "Views in the first 7 days per video", H: 300, clip: 0.92, lineName: "Running median",
    items: vids.map((v, i) => ({ value: vals[i], cls: vals[i] >= top ? "hi" : "", href: vlink(v.id),
      tip: `<b>${esc(v.title)}</b><br>${v.published} · first 7 days: <b>${fmt(vals[i])}</b> views, ${firstWeek[v.id][1]} subs` })),
    line: rollingMedian(vals), xFmt: i => vids[i].published,
  });
}

// ---------- 2. trends ----------
const TRENDS = [
  { key: "ctr", name: "Thumbnail CTR", f: ctrOk, fmt: v => v.toFixed(1) + "%" },
  { key: "ret", name: "Retention (% watched)", f: v => v.avd_pct, fmt: v => Math.round(v) + "%" },
  { key: "conv", name: "Subs per 1K views", f: subsPer1k, fmt: v => v.toFixed(1) },
  { key: "score", name: "Score (× your average then)", f: v => v.baseline ? v.score : null, fmt: v => v.toFixed(2) + "×", medianOnly: true },  // one 145× hit would flatten the raw line
];

function drawTrends() {
  const vids = [...myChannel.videos].sort((a, b) => -byNewest(a, b));
  for (const el of document.querySelectorAll("[data-trend]")) {
    const t = TRENDS.find(t => t.key === el.dataset.trend), raw = vids.map(v => t.f(v) ?? null);
    lineChart(el, { n: vids.length, H: 220, fit: true, label: t.name, yFmt: t.fmt, xFmt: i => vids[i].published,
      series: [...(t.medianOnly ? [] : [{ cls: "peer", name: t.name, values: raw }]), { cls: "main", name: "Running median", values: rollingMedian(raw) }] });
  }
}

// ---------- 3–5. pattern tables ----------
function groupBy(vids, key) {
  const g = {};
  for (const v of vids) { const k = key(v); if (k != null) (g[k] ||= []).push(v); }
  return Object.entries(g).map(([label, list]) => ({ label, list }));
}

// One row per group: how many videos, and their medians. The bar shows score against the channel median.
function patternTable(groups, { sort = false, note = true } = {}) {
  const all = myChannel.videos, overall = medOf(all, v => v.score) || 1;
  if (sort) groups = [...groups].sort((a, b) => medOf(b.list, v => v.score) - medOf(a.list, v => v.score));
  return `<div class="ptable"><div class="prow2 head"><span></span><span class="num">Videos</span><span>Score vs channel median</span>
      <span class="num">First 7 days</span><span class="num">CTR</span><span class="num">Retention</span><span class="num">Subs / 1K</span></div>
    ${groups.map(({ label, list }) => {
      const sc = medOf(list, v => v.score), lift = sc / overall, few = list.length < 3, w7 = medOf(list, week7), c = medOf(list, ctrOk), r = medOf(list, v => v.avd_pct), s = medOf(list, subsPer1k);
      return `<div class="prow2 ${few ? "few" : ""}" title="${few ? "Under 3 videos: too few to trust" : ""}"><span class="plabel">${esc(label)}</span><span class="num">${list.length}</span>
        <span class="lift"><i class="${lift >= 1.15 ? "up" : lift <= 0.85 ? "down" : ""}" style="width:${Math.min(100, lift * 50)}%"></i><b>${sc ? sc.toFixed(2) + "×" : "–"}</b></span>
        <span class="num">${w7 ? fmt(w7) : "–"}</span><span class="num">${c ? c.toFixed(1) + "%" : "–"}</span>
        <span class="num">${r ? Math.round(r) + "%" : "–"}</span><span class="num">${s ? s.toFixed(1) : "–"}</span></div>`;
    }).join("")}</div>${note ? patternNote() : ""}`;
}
const patternNote = () => `<p class="hint">Bar midpoint = your channel median (${(medOf(myChannel.videos, v => v.score) || 1).toFixed(2)}×). Faded rows have under 3 videos.</p>`;

const bucket = (v, edges, labels) => labels[edges.findIndex(e => v < e)] ?? labels[labels.length - 1];

function packagingHTML(vids) {
  const len = v => [...v.title].length;
  const sections = [
    ["Title length", v => bucket(len(v), [36, 56, Infinity], ["Short (under 36 characters)", "Medium (36–55)", "Long (56+)"])],
    ["Number in the title", v => /\d/.test(v.title) ? "Has a number" : "No number"],
    ["Question", v => /[?？]/.test(v.title) ? "Asks a question" : "No question"],
    ["Language", v => /[a-z]{3,}/i.test(v.title) ? (/[\u0E00-\u0E7F]/.test(v.title) ? "Thai + English words" : "English only") : "Thai only"],
    ["Structure", v => /[:|]/.test(v.title) ? "Two parts (: or |)" : "One phrase"],
    ["Video length", v => bucket(v.seconds / 60, [10, 15, 20, Infinity], ["Under 10 min", "10–15 min", "15–20 min", "20+ min"])],
  ];
  return sections.map(([name, f]) => `<div class="subhead">${name}</div>${patternTable(groupBy(vids, f), { note: false })}`).join("") + patternNote();
}

function timingHTML(vids) {
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const when = v => new Date(v.published_at || v.published);
  const gap = vids.map((v, i) => i ? (when(v) - when(vids[i - 1])) / 864e5 : null);
  const gapOf = new Map(vids.map((v, i) => [v.id, gap[i]]));
  const sections = [
    ["Day of the week", v => DAYS[when(v).getDay()], g => g.sort((a, b) => DAYS.indexOf(a.label) - DAYS.indexOf(b.label))],
    ["Time of day", v => { const h = when(v).getHours(); return h >= 5 && h < 11 ? "Morning (5–11)" : h < 17 && h >= 11 ? "Afternoon (11–17)" : h >= 17 && h < 22 ? "Evening (17–22)" : "Night (22–5)"; }],
    ["Days since the previous upload", v => { const d = gapOf.get(v.id); return d == null ? null : bucket(d, [8, 15, 31, Infinity], ["Within a week", "8–14 days", "15–30 days", "Over a month"]); }],
  ];
  return sections.map(([name, f, order]) => { let g = groupBy(vids, f); if (order) g = order(g); return `<div class="subhead">${name}</div>${patternTable(g, { note: false })}`; }).join("") + patternNote();
}

document.addEventListener("click", e => {
  if (e.target.closest("[data-fw-refresh]") && view === "deep") { loadFirstWeek(true); renderMeView(); }
});
