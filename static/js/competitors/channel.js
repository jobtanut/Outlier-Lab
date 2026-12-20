// One competitor (/competitors#<channel id>): how they're doing, every recent upload, what wins for them, and how you compare.

let compSort = "newest";   // recent-videos order: "newest" or "score"

function openCompetitor() {
  const data = competitorsFor();
  if (!data || data.error) return data;
  const c = data.channels.find(c => c.id === openCompetitorId) || competitors.extra?.[openCompetitorId];
  if (!c) { if (!competitors.extra?.[openCompetitorId]) { (competitors.extra ||= {})[openCompetitorId] = null; loadOneCompetitor(openCompetitorId); } return null; }
  return c;
}

function competitorPageHTML() {
  const c = openCompetitor();
  const back = `<a class="back" href="/competitors">← All competitors</a>`;
  if (!c) return back + `<p class="hint">Loading channel…</p>`;
  if (c.error) return back + `<p class="hint">Not available: ${esc(c.error)}</p>`;

  const them = channelSummary(c.videos, c.subscribers), you = channelSummary(myPublicVideos(), myChannel.subscribers);
  const vids = [...c.videos].sort(compSort === "score" ? (a, b) => b.score - a.score : byNewest);
  const vs = (a, b, f = v => v.toFixed(1)) => a == null || b == null ? "" : `you: ${f(b)}`;
  return `${back}
  <div class="vhead comp-head">${c.avatar ? `<img class="avatar big" src="${esc(c.avatar)}" alt="">` : ""}
    <div><h2>${esc(c.title)}</h2>
      <div class="vmeta">${c.handle ? esc(c.handle) + " · " : ""}${fmt(c.subscribers)} subscribers · ${fmt(c.video_count)} videos · ${fmt(c.total_views)} views
        · <a href="https://www.youtube.com/channel/${c.id}" target="_blank" rel="noopener">YouTube ↗</a></div></div></div>
  <div class="kpis five">
    ${tile("Uploads, last 30 days", them.uploads30, null, true, `you: ${you.uploads30}${c.shorts_recent ? ` · plus ${c.shorts_recent} Shorts in 120d` : ""}`, "t-sky")}
    ${tile("Median views", fmt(them.medianViews), null, true, `you: ${fmt(you.medianViews)}`, "t-lemon")}
    ${tile("Views per 1K subs", them.viewsPer1kSubs == null ? "–" : Math.round(them.viewsPer1kSubs), null, true, `you: ${you.viewsPer1kSubs == null ? "–" : Math.round(you.viewsPer1kSubs)}`, "t-gold")}
    ${tile("Median score", them.medianScore ? them.medianScore.toFixed(2) + "×" : "–", null, true, vs(them.medianScore, you.medianScore, v => v.toFixed(2) + "×"), "t-deep")}
    ${tile("2×+ videos, 120 days", them.outliers, null, true, `you: ${you.outliers}`, "t-sky")}
  </div>
  <div class="box"><div class="box-h"><h2>Every upload, last ${RECENT_DAYS_LABEL}</h2><small>bar = views · dashed line = their median at the time · gold = 2×+ · click to watch</small></div>
    <div class="chart" id="compChart"></div></div>
  <div class="row r-split">
    <div class="box"><div class="box-h"><h2>Recent videos</h2><span class="spacer"></span>
      <span class="seg"><button class="${compSort === "newest" ? "on" : ""}" data-comp-sort="newest">Newest</button><button class="${compSort === "score" ? "on" : ""}" data-comp-sort="score">Best score</button></span></div>
      ${vids.length ? compVideoList(vids, false) : `<p class="hint">No long-form uploads in the last ${RECENT_DAYS_LABEL}.</p>`}</div>
    <div class="box"><div class="box-h"><h2>Words that win for them</h2></div>
      <p class="hint">Their videos with these words beat their usual score by this much. <i>you</i> = also in your titles.</p>
      ${wordChips(winningWords(c.videos, 2).slice(0, 14), myWords())}
      <div class="subhead">Topics they cover</div>${topicSpread(c.videos)}</div>
  </div>`;
}
const RECENT_DAYS_LABEL = "120 days";

function drawCompetitorChart() {
  const c = openCompetitor(); if (!c || c.error) return;
  const vids = [...c.videos].sort((a, b) => -byNewest(a, b));
  barChart($("compChart"), {
    label: `${c.title}: views per upload`, H: 220, lineName: "Their median then",
    items: vids.map(v => ({ value: v.views, cls: ageDays(v) < MIN_SCORE_AGE ? "lo" : v.score >= 2 ? "hi" : "",
      tip: `<b>${esc(v.title)}</b><br>${shortDate(v.published_at.slice(0, 10))} · ${fmt(v.views)} views · ${ageDays(v) < MIN_SCORE_AGE ? "too new to judge" : v.score.toFixed(1) + "× their median"}`,
      href: `https://www.youtube.com/watch?v=${v.id}` })),
    line: vids.map(v => v.baseline || null),
    xFmt: i => shortDate(vids[i].published_at.slice(0, 10)),
  });
}

document.addEventListener("click", e => {
  const b = e.target.closest("[data-comp-sort]");
  if (b && view === "competitor") { compSort = b.dataset.compSort; renderMeView(); }
});

PAGES.competitor = competitorPageHTML;
