// Channel → Deep analysis (/channel#deep): the stats chain and the patterns across all your long-form videos.
//   1. The 28-day chain                 5. Topic performance
//   2. Recent uploads, link by link     6. Packaging (title and length patterns)
//   3. First 7 days of each video       7. Timing (day, hour, gap since the last upload)
//   4. Trends over time
// Everything counts ENGAGED views (see channel/data.js). "Score" = engaged views ÷ the median of your
// earlier videos, so old and new videos compare fairly despite channel growth.

let firstWeek = null;   // {video_id: [engaged views, subs, complete, views]} | {loading} | {error}

async function loadFirstWeek(fresh = false) {
  firstWeek = { loading: true };
  try { firstWeek = await getJSON(`/api/mychannel/firstweek${fresh ? "?fresh=1" : ""}`); }
  catch (e) { firstWeek = { error: e.message }; }
  if (view === "deep") renderMeView();
}

const week7 = v => { const w = firstWeek?.[v.id]; return w && w[2] ? w[0] : null; };   // complete weeks only
const rollingMedian = (vals, k = 5) => vals.map((_, i) => { const w = vals.slice(Math.max(0, i - k + 1), i + 1).filter(v => v != null); return w.length >= 3 ? median(w) : null; });

function deepHTML() {
  if (!firstWeek) loadFirstWeek();
  holdReady();
  const vids = [...myChannel.videos].sort((a, b) => -byNewest(a, b));   // oldest first
  const fwState = !firstWeek || firstWeek.loading ? `<p class="hint">Loading the first week of every video… (first time only, about 20 seconds)</p>`
    : firstWeek.error ? `<p class="hint">Not available: ${esc(firstWeek.error)}</p>` : "";
  return `${meHead()}
  <div class="box"><div class="box-h"><h2>The chain</h2><small>reach → click → hold → convert, last ${myChannel.pulse?.days || 28} days vs the ${myChannel.pulse?.days || 28} before</small></div>${chainHTML()}</div>
  <div class="box"><div class="box-h"><h2>Recent uploads, link by link</h2><small>each against your own medians · red = the weakest link</small></div>${linkByLink(vids)}</div>
  <div class="box"><div class="box-h"><h2>First 7 days</h2><small>engaged views in each video's first week, oldest → newest · dashed = running median of 5 · gold = best quarter · ↑ = taller than the chart</small>
      <span class="spacer"></span><button class="rbtn" data-fw-refresh><span>↻</span></button></div>
    ${fwState || `<div class="chart" id="fwChart"></div>${firstWeekSummary(vids)}`}</div>
  <div class="box"><div class="box-h"><h2>Trends over time</h2><small>per upload, running median of 5 · are you getting better?</small></div>
    <div class="r-two row">${TRENDS.map(t => `<div><div class="subhead">${t.name}</div><div class="chart" data-trend="${t.key}"></div></div>`).join("")}</div></div>
  <div class="box"><div class="box-h"><h2>Topic performance</h2><small>sorted by median score</small></div>
    ${patternTable(groupBy(vids, v => v.topic || "other"), { sort: true })}</div>
  <div class="box"><div class="box-h"><h2>Packaging</h2><small>title and length patterns</small></div>${packagingHTML(vids)}</div>
  <div class="box"><div class="box-h"><h2>Timing</h2><small>your local time</small></div>${timingHTML(vids)}</div>`;
}

// ---------- recent uploads, link by link ----------
// Each link as a ratio to your own median (1.00 = typical). The lowest is where that video lost,
// and the stats guide's pattern table says what to do about it.
const LINKS = [
  { k: "reach", name: "Reach", f: x => week7(x), tip: "First-week engaged views", show: fmt,
    fix: "Few people were shown it. Wider topic next time; leave this video alone." },
  { k: "click", name: "Click", f: ctrOk, tip: "Thumbnail CTR", show: v => v.toFixed(1) + "%",
    fix: "Weak packaging or the wrong topic. A/B test a new title and thumbnail." },
  { k: "hook", name: "Hook", f: hold30, tip: "Still watching at 30 s", show: v => Math.round(v) + "%", bar: () => 50,
    fix: "The opening doesn't match the promise. Fix the first two sentences in the next script." },
  { k: "hold", name: "Hold", f: x => x.avd_pct, tip: "Retention", show: v => Math.round(v) + "%", bar: x => x.retBar,
    fix: "The middle drags. Find the dips on the video page and cut that kind of section." },
  { k: "convert", name: "Convert", f: subsPer1k, tip: "Net subs per 1K engaged views", show: v => v.toFixed(1),
    fix: "No reason to come back. Link to the next video in the series." },
];
function linkByLink(vids) {
  const recent = [...vids].reverse().filter(x => ageDays(x) >= 7).slice(0, 10);
  // "Your usual" = median of the 30 uploads before these, so it reflects the channel as it is now
  const usual = [...vids].reverse().filter(x => ageDays(x) >= 7).slice(10, 40);
  const med = Object.fromEntries(LINKS.map(l => [l.k, medOf(usual, l.f)]));
  return `<div class="ltable"><div class="lrow head"><span>Video</span>${LINKS.map(l => `<span class="num" title="${l.tip}">${l.name}</span>`).join("")}<span>What to do</span></div>
    ${recent.map(x => {
      const r = LINKS.map(l => { const v = l.f(x), bar = l.bar ? l.bar(x) : med[l.k]; return { l, v, rel: v != null && bar ? v / bar : null, bar }; });
      const worst = r.filter(c => c.rel != null).sort((a, b) => a.rel - b.rel)[0];
      return `<a class="lrow" href="${vlink(x.id)}"><span class="vt">${esc(x.title)}</span>
        ${r.map(c => `<span class="num ${c === worst && c.rel < 0.9 ? "worst" : c.rel >= 1.1 ? "good" : ""}" title="${c.l.tip}: ${c.v != null ? c.l.show(c.v) : "–"} vs ${c.bar != null ? c.l.show(c.bar) : "–"}${c.l.bar ? "" : " (median of the 30 uploads before these)"}">${c.v != null ? c.l.show(c.v) : "–"}</span>`).join("")}
        <span class="fix">${worst && worst.rel < 0.9 ? `<b>${worst.l.name}:</b> ${worst.l.fix}` : "Every link at or above your usual."}</span></a>`;
    }).join("")}</div>
    <p class="hint">Hover a number to see the bar it's judged against: the median of your 30 uploads before these, 50% for the hook, and your videos of similar length for hold. Videos under 7 days old are left out.</p>`;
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
    label: "Engaged views in the first 7 days per video", H: 300, clip: 0.92, lineName: "Running median",
    items: vids.map((v, i) => ({ value: vals[i], cls: vals[i] >= top ? "hi" : "", href: vlink(v.id),
      tip: `<b>${esc(v.title)}</b><br>${v.published} · first 7 days: <b>${fmt(vals[i])}</b> engaged views (${fmt(firstWeek[v.id][3])} plain), ${firstWeek[v.id][1]} subs` })),
    line: rollingMedian(vals), xFmt: i => vids[i].published,
  });
}

// ---------- 2. trends ----------
const TRENDS = [
  { key: "ctr", name: "Thumbnail CTR", f: ctrOk, fmt: v => v.toFixed(1) + "%" },
  { key: "hold", name: "Still watching at 30 seconds", f: hold30, fmt: v => Math.round(v) + "%" },
  { key: "ret", name: "Retention vs your videos of similar length", f: v => v.retRel, fmt: v => v.toFixed(2) + "×" },
  { key: "wpm", name: "Watch minutes per 1K impressions", f: watchPer1k, fmt: v => Math.round(v) },
  { key: "conv", name: "Net subs per 1K engaged views", f: subsPer1k, fmt: v => v.toFixed(1) },
  { key: "score", name: "Score (× your median then)", f: v => v.baseline ? v.score : null, fmt: v => v.toFixed(2) + "×", medianOnly: true },  // one 145× hit would flatten the raw line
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

// One row per group: how many videos, and their medians along the chain. The bar shows score against the channel median.
const PATTERN_COLS = [
  ["First 7 days", week7, fmt, "Engaged views in the first week"],
  ["CTR", ctrOk, v => v.toFixed(1) + "%", "Thumbnail CTR " + "(reach reports only go back so far)"],
  ["30 s", hold30, v => Math.round(v) + "%", "Still watching at 30 seconds (50%+ = above-typical intro)"],
  ["Ret ×", v => v.retRel, v => v.toFixed(2) + "×", "Retention against your videos of similar length (1.00 = same)"],
  ["Min / 1K impr", watchPer1k, v => Math.round(v), "Watch minutes per 1,000 impressions = CTR × AVD × 10"],
  ["Subs / 1K", subsPer1k, v => v.toFixed(1), "Net subscribers per 1,000 engaged views"],
];
function patternTable(groups, { sort = false, note = true } = {}) {
  const all = myChannel.videos, overall = medOf(all, v => v.score) || 1;
  if (sort) groups = [...groups].sort((a, b) => medOf(b.list, v => v.score) - medOf(a.list, v => v.score));
  return `<div class="ptable"><div class="prow2 head"><span></span><span class="num">Videos</span><span>Score vs channel median</span>
      ${PATTERN_COLS.map(([h, , , tip]) => `<span class="num" title="${tip}">${h}</span>`).join("")}</div>
    ${groups.map(({ label, list }) => {
      const sc = medOf(list, v => v.score), lift = sc / overall, few = list.length < 3;
      return `<div class="prow2 ${few ? "few" : ""}" title="${few ? "Under 3 videos: too few to trust" : ""}"><span class="plabel">${esc(label)}</span><span class="num">${list.length}</span>
        <span class="lift"><i class="${lift >= 1.15 ? "up" : lift <= 0.85 ? "down" : ""}" style="width:${Math.min(100, lift * 50)}%"></i><b>${sc ? sc.toFixed(2) + "×" : "–"}</b></span>
        ${PATTERN_COLS.map(([, f, show]) => { const m = medOf(list, f); return `<span class="num">${m != null ? show(m) : "–"}</span>`; }).join("")}</div>`;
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

PAGES.deep = deepHTML;
