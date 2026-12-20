// Competitors (/competitors): you next to every competitor, their recent uploads, and the title words that win for them.

let compFeed = "all";   // recent-videos filter: "all" or "outliers"

function competitorsHTML() {
  const data = competitorsFor();
  const head = `<div class="me-head"><h2>Competitors</h2>
    ${data?.groups ? `<label class="field">Watchlist group <select class="ctl" data-comp-group>${data.groups.map(g =>
      `<option ${g === data.group ? "selected" : ""}>${esc(g)}</option>`).join("")}</select></label>` : ""}
    <span class="spacer"></span>${data?.updated ? `<span>Updated ${new Date(data.updated).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>` : ""}
    <button class="rbtn" data-comp-refresh><span>↻</span> Refresh</button></div>`;
  if (!data) return head + `<p class="hint">Loading competitors… (the first load fetches each channel's recent uploads)</p>`;
  if (data.error) return head + `<p class="hint">Not available: ${esc(data.error)}</p>`;
  if (!data.channels.length) return head + `<div class="empty"><h2>No channels in “${esc(data.group)}”</h2>Add channels to this group in Ideas → Sources, or pick another group.</div>`;

  const vids = allCompetitorVideos(data).filter(v => ageDays(v) <= 30).sort(byNewest);
  const shown = compFeed === "outliers" ? vids.filter(v => v.score >= 2 && ageDays(v) >= MIN_SCORE_AGE) : vids;
  const mine = myWords();
  return `${head}
  ${Object.keys(data.errors || {}).length ? `<div class="alert">${Object.keys(data.errors).length} channel(s) couldn't be loaded.</div>` : ""}
  <div class="box"><div class="box-h"><h2>Side by side</h2><small>last 10 long-form uploads older than ${MIN_SCORE_AGE} days</small></div>${compareTable(data)}</div>
  <div class="row r-split">
    <div class="box"><div class="box-h"><h2>Their recent videos</h2><small>last 30 days</small><span class="spacer"></span>
      <span class="seg"><button class="${compFeed === "all" ? "on" : ""}" data-comp-feed="all">All ${vids.length}</button><button class="${compFeed === "outliers" ? "on" : ""}" data-comp-feed="outliers">2×+ only</button></span></div>
      ${shown.length ? compVideoList(shown) : `<p class="hint">Nothing here yet.</p>`}</div>
    <div class="box"><div class="box-h"><h2>Words that win</h2><small>in their titles, across all ${data.channels.length} channels</small></div>
      <p class="hint">Videos with these words beat their channel's usual score by this much. <i>you</i> = also in your titles.</p>
      ${wordChips(winningWords(allCompetitorVideos(data)).slice(0, 18), mine)}
      <div class="subhead">Topics they cover</div>${topicSpread(allCompetitorVideos(data))}</div>
  </div>`;
}

// One row per channel, you first. Bars show each column against the best in it.
function compareTable(data) {
  const rows = [{ you: true, id: "", title: myChannel.title, avatar: youtube?.avatar, subscribers: myChannel.subscribers, s: channelSummary(myPublicVideos(), myChannel.subscribers) },
    ...data.channels.map(c => ({ ...c, s: channelSummary(c.videos, c.subscribers) }))];
  const cols = [
    ["Subscribers", r => r.subscribers, fmt],
    ["Uploads / 30d", r => r.s.uploads30, v => v],
    ["Median views", r => r.s.medianViews, fmt],
    ["Views per 1K subs", r => r.s.viewsPer1kSubs, v => v == null ? "–" : Math.round(v)],
    ["Median score", r => r.s.medianScore, v => v ? v.toFixed(2) + "×" : "–"],
    ["2×+ videos (120d)", r => r.s.outliers, v => v],
  ];
  const max = cols.map(([, f]) => Math.max(1e-9, ...rows.map(f).filter(v => v != null)));
  return `<div class="ctable"><div class="ctr head"><span>Channel</span>${cols.map(([h]) => `<span class="num">${h}</span>`).join("")}<span>Best recent video</span></div>
    ${rows.map(r => `<${r.you ? "div" : `a href="/competitors#${r.id}"`} class="ctr ${r.you ? "you" : "clickable"}">
      <span class="cname">${r.avatar ? `<img class="avatar" src="${esc(r.avatar)}" alt="">` : ""}<b>${esc(r.title)}</b>${r.you ? ` <i>you</i>` : ""}</span>
      ${cols.map(([, f, show], k) => { const v = f(r); return `<span class="num">${show(v)}<i class="cbar" style="width:${v == null ? 0 : Math.max(2, v / max[k] * 100)}%"></i></span>`; }).join("")}
      <span class="cbest">${r.s.best ? `${esc(r.s.best.title)} <span class="badge ${tier(r.s.best.score)}">${r.s.best.score.toFixed(1)}×</span>` : "–"}</span>
    </${r.you ? "div" : "a"}>`).join("")}</div>`;
}

// How their videos spread over your topic clusters, and how each topic scores for them
function topicSpread(videos) {
  const groups = {};
  for (const v of videos) (groups[topicOf(v.title) || "other"] ||= []).push(v);
  const rows = Object.entries(groups).filter(([t]) => t !== "other").sort((a, b) => b[1].length - a[1].length);
  if (!rows.length) return `<p class="hint">None of their titles match your topic clusters.</p>`;
  return bars(rows.map(([t, vs]) => ({ t, n: vs.length, sc: medOf(vs.filter(v => ageDays(v) >= MIN_SCORE_AGE), v => v.score) })),
    r => `${r.t} · ${r.sc ? r.sc.toFixed(1) + "×" : "–"}`, r => r.n, n => n + " videos");
}

// Buttons and selects on both Competitors pages
document.addEventListener("click", e => {
  if (!["competitors", "competitor"].includes(view)) return;
  if (e.target.closest("[data-comp-refresh]")) { loadCompetitors(true); renderMeView(); }
  const feed = e.target.closest("[data-comp-feed]");
  if (feed) { compFeed = feed.dataset.compFeed; renderMeView(); }
});
document.addEventListener("change", e => {
  if (!e.target.matches("[data-comp-group]")) return;
  try { localStorage.setItem("compGroup", e.target.value); } catch {}
  loadCompetitors(); renderMeView();
});

PAGES.competitors = competitorsHTML;
