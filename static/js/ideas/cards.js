// Ideas page: which cards show, how each card is drawn, and moving cards between tabs.

function visible() {
  const ch = $("chFilter").value, src = $("srcFilter").value, sort = $("sort").value;
  const list = appState.signals.filter(s => s.status === tab && (!ch || s.channel_id === ch) && (!src || s.source === src)
    && Object.keys(RANGES).every(k => inRange(k, s)));
  const key = { score: s => s.score, ratio: s => s.score / s.min_score, views: s => s.views, vph, foryou: forYou,
    fit: s => audienceFit(s)?.score ?? -1,
    newest: s => +new Date(s.published) }[sort];
  return list.sort((a, b) => key(b) - key(a));
}

function render() {
  renderKillOutdated();
  const counts = Object.fromEntries(STATUSES.map(st => [st, appState.signals.filter(s => s.status === st).length]));
  $("tabs").innerHTML = STATUSES.map(st =>
    `<button class="tab ${st === tab ? "on" : ""}" data-tab="${st}">${st}<b>${counts[st]}</b></button>`).join("");
  const meMode = view !== "ideas";
  $("meView").hidden = !meMode; $("grid").hidden = meMode; $("keys").hidden = meMode;
  if (meMode) renderMeView();

  // channel filter lists every channel that has a card, watched or not
  const cur = $("chFilter").value;
  const names = new Map(appState.signals.map(s => [s.channel_id, s.channel]));
  appState.channels.forEach(c => names.set(c.id, c.title || c.id));
  $("chFilter").innerHTML = `<option value="">All channels</option>` + [...names].sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, t]) => `<option value="${id}" ${id === cur ? "selected" : ""}>${esc(t)}</option>`).join("");

  const sc = appState.scout || {};
  // Progress bar along the bottom of the header while any job runs (sliding stripe until a % is known)
  $("jobRow").hidden = !sc.running;
  const track = $("jobRow").querySelector(".jobtrack");
  track.classList.toggle("indeterminate", sc.running && sc.progress == null);
  track.querySelector("i").style.width = sc.running && sc.progress != null ? `${Math.max(2, sc.progress * 100)}%` : "";
  $("jobPct").textContent = sc.running && sc.progress != null ? `${Math.round(sc.progress * 100)}%` : "";
  $("stopJob").disabled = !!sc.cancel;
  $("stopJob").textContent = sc.cancel ? "Stopping…" : "■ Stop";
  $("scoutScope").disabled = !!sc.running;
  $("runScout").disabled = !!sc.running || !selectedScopes().length;
  $("runScout").textContent = sc.running ? "Scouting…" : "Run scout";
  const active = appState.channels.filter(c => c.active).length;
  const kws = appState.keywords.filter(k => k.active).length;
  $("statusLine").innerHTML = [
    sc.running ? esc(sc.message) : sc.last_run
      ? `Last run ${new Date(sc.last_run).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · ${esc(sc.message)} · ~${sc.units} units`
      : "Not run yet",
    sc.error ? `<span class="err">${esc(sc.error)}</span>` : "",
    new Date() < new Date(MIXED_BASELINE_UNTIL) ? `<span title="YouTube changed how public views count on 24 Aug 2026. Videos published since then are compared with baselines that mix both counts, so their scores run high by an unknown amount per channel.">≈ scores on videos after 24 Aug run high until about 20 Feb 2027</span>` : ""
  ].filter(Boolean).join(" · ");
  $("rules").textContent = `${active} channels · ${kws} keywords · watchlist: last ${appState.lookback_days} days, `
    + `searches: last ${appState.search_days} days · `
    + `bar 3× at 300K+ subs, 5× at 100K+, 10× below`;
  $("filterCount").textContent = [$("srcFilter").value, $("chFilter").value].filter(Boolean).length + activeRanges() || "";

  renderChips();
  const items = visible();
  sel = Math.min(sel, Math.max(items.length - 1, 0));
  $("grid").innerHTML = items.length ? items.map((s, i) => card(s, i)).join("") :
    `<div class="empty" style="grid-column:1/-1"><h2>${tab === "New" ? "Nothing new to triage" : "Nothing here yet"}</h2>
     ${tab === "New" ? "Run the scout to pull fresh outliers from your watchlist and keyword searches." : ""}</div>`;

  $("sugBadge").textContent = appState.suggested.length || "";
  fitBar();
  $("sugCount").textContent = appState.suggested.length;
  renderWatchlist();
  renderSuggested();
  renderKeywords();
}

function renderSuggested() {
  $("sugList").innerHTML = appState.suggested.length ? appState.suggested.map(c => `
    <div class="ch" data-sug="${c.id}">
      <div class="ch-top">
        <a class="ch-name" href="https://www.youtube.com/channel/${c.id}" target="_blank" rel="noopener" style="color:inherit">${esc(c.title)}</a>
        <span class="pill strong">${c.hits} outlier${c.hits > 1 ? "s" : ""} · best ${c.best_score.toFixed(2)}×</span>
      </div>
      <div class="ch-stats">
        ${subsPill(c.subscribers)}
        <span>avg ${fmt(c.median_views)}</span>
        <span>bar ${c.min_score}×</span>
      </div>
      <div class="ch-ctl">
        <select data-grp><option>Direct</option><option selected>Adjacent</option><option>Global</option></select>
        <button data-add>Add to watchlist</button>
        <button data-dismiss>Dismiss</button>
      </div>
    </div>`).join("") : `<p class="hint">No suggestions yet. They appear after scout runs find repeat outliers.</p>`;
}

function renderKeywords() {
  const topics = appState.keywords.filter(k => k.kind !== "format"), formats = appState.keywords.filter(k => k.kind === "format");
  const pillars = [...new Set(topics.map(k => k.pillar || "No pillar"))];
  $("pillars").innerHTML = pillars.map(p => `<option value="${esc(p)}">`).join("");
  const row = k => `
      <div class="kw ${k.active ? "" : "off"}" data-kw="${k.id}">
        <span class="pill">${k.lang}</span><span class="term">${esc(k.term)}</span>
        <button data-toggle>${k.active ? "Pause" : "Resume"}</button>
        <button data-remove>Remove</button>
      </div>`;
  $("kwList").innerHTML =
    (formats.length ? `<div class="kw-group">Formats · any niche</div>` + formats.map(row).join("") : "") +
    pillars.map(p => `<div class="kw-group">Topic · ${esc(p)}</div>` +
      topics.filter(k => (k.pillar || "No pillar") === p).map(row).join("")).join("");
}

function sourceTag(s) {
  if (s.source === "Search") return `<span class="pill search">Search · ${esc(s.keyword)}</span>`;
  if (s.source === "Format") return `<span class="pill format">Format · ${esc(s.keyword)}</span>`;
  if (s.source === "Manual") return `<span class="pill manual">${s.keyword ? "From playlist · " + esc(s.keyword) : "Added by link"}</span>`
    + (s.score < s.min_score ? ` <span class="pill">Below bar</span>` : "");
  return `<span class="pill">${esc(s.grp || "Watchlist")}</span>`;
}

// Relative performance, spelled out on hover: views against this channel's own average
// from the same period, so 1M on a 500K channel (2×) beats 2M on a 5M channel (0.4×)
function scoreMath(s) {
  const n = x => Math.round(x).toLocaleString("en-US");
  return `${n(s.views)} views ÷ ${n(s.median_views)} channel avg (same period) = ${s.score.toFixed(2)}×`
    + ` · needs ${s.min_score}× at ${fmt(s.subscribers)} subs`;
}

// Public view counts changed on 24 Aug 2026 (autoplay now counts). A video published after that is
// compared with a 180-day baseline that mixes both ways of counting, so its score runs high by an
// unknown amount. Clears itself once baselines are all new-style (~20 Feb 2027).
const MIXED_BASELINE_UNTIL = "2027-02-20";
const mixedBaseline = s => new Date() < new Date(MIXED_BASELINE_UNTIL) && (s.published_at || s.published) >= "2026-08-24";

// Killed cards expire (server deletes them) kill_expiry_days after the kill
function killedPill(s) {
  if (s.status !== "Killed" || !s.killed_at) return "";
  const left = Math.max(0, Math.ceil((appState.kill_expiry_days || 30) - (Date.now() - new Date(s.killed_at)) / 864e5));
  return `<span class="pill" title="Killed ${new Date(s.killed_at).toLocaleDateString()}. Back to New (U) keeps it.">`
    + `Disappears in ${left} day${left === 1 ? "" : "s"}</span>`;
}

function card(s, i) {
  const ratio = s.score / s.min_score;
  // Every card can move to any other state directly (Killed only goes back to New)
  const moves = s.status === "Killed" ? [["New", "", "Back to New", "U"]] : [
    ["Promoted", "p", "Promote", "P"], ["Parked", "l", "Park", "L"], ["Killed", "k", "Kill", "X"], ["New", "", "Back to New", "U"],
  ].filter(([st]) => st !== s.status);
  const actions = moves.map(([st, cls, label, key]) =>
    `<button class="${cls}" data-act="${st}">${label}<kbd>${key}</kbd></button>`).join("");
  return `<article class="card ${i === sel ? "sel" : ""}" data-id="${s.video_id}" data-i="${i}">
    <a class="thumb" href="${s.url}" target="_blank" rel="noopener">
      <img loading="lazy" src="https://i.ytimg.com/vi/${s.video_id}/mqdefault.jpg" alt="">
      <span class="score ${tier(s.score)}" title="${scoreMath(s)}${mixedBaseline(s) ? " · ⚠ published after YouTube's 24 Aug view-count change: this score likely runs high" : ""}">${mixedBaseline(s) ? "≈" : ""}${s.score.toFixed(2)}×<small>bar ${s.min_score}×</small></span>
      <span class="dur">${dur(s.seconds)}</span>
    </a>
    <div class="body">
      <h3 class="title"><a href="${s.url}" target="_blank" rel="noopener">${esc(s.title)}</a></h3>
      <div class="meta">
        <span><b>${esc(s.channel)}</b></span>
        ${subsPill(s.subscribers)}
        <span>${fmt(s.views)} views</span>
      </div>
      <div class="meta">
        <span>avg ${fmt(s.median_views)}</span>
        <span>${ageDays(s)} days</span>
      </div>
      <div class="meta">
        ${fitPill(s)}
        <span><b>${fmtRate(vph(s))}</b> views/hr</span>
        ${killedPill(s)}
        ${ageDays(s) > OUTDATED_DAYS ? `<span class="pill outdated">Outdated</span>` : ""}
        ${ratio >= 2 ? `<span class="pill strong">${ratio.toFixed(1)}× over bar</span>` : ""}
      </div>
      <div class="meta">
        ${sourceTag(s)}
      </div>
    </div>
    <div class="actions">${actions}</div>
  </article>`;
}

function renderWatchlist() {
  $("chList").innerHTML = appState.channels.map(c => `
    <div class="ch ${c.active ? "" : "off"}" data-ch="${c.id}">
      <div class="ch-top">
        <span class="ch-name">${esc(c.title || c.id)}</span>
        <span class="pill">bar ${c.min_score ?? "?"}×</span>
      </div>
      <div class="ch-stats">
        ${subsPill(c.subscribers)}
        <span>avg ${fmt(c.median_views)}</span>
        <span>${c.baseline_videos ?? "–"} baseline videos${c.baseline_videos != null && c.baseline_videos < 10 ? " ⚠︎" : ""}</span>
        <span>${c.last_checked ? "checked " + ago(c.last_checked) : "not checked yet"}</span>
      </div>
      <div class="ch-ctl">
        <select data-grp>${["Direct", "Adjacent", "Global"].map(g => `<option ${g === c.grp ? "selected" : ""}>${g}</option>`).join("")}</select>
        <button data-toggle>${c.active ? "Pause" : "Resume"}</button>
        <button data-remove>Remove</button>
      </div>
    </div>`).join("");
}

async function setStatus(id, status) {
  await api(`/api/signals/${id}`, { method: "POST", body: { status } });
}
