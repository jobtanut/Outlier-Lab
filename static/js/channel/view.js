// Draws whichever page is open (all but Ideas), handles its buttons, and polls refresh jobs (with a toast when done).

function renderMeView() {
  const v = $("meView");
  if (!myChannel) { v.innerHTML = `<p class="hint">Loading…</p>`; return; }
  if (!myChannel.updated) {
    v.innerHTML = `<div class="empty"><h2>Your channel, analysed</h2>
      Channel health, what to do next, and a deep-dive on every video.<br><br>
      <button class="btn primary" data-me-refresh>Load my channel</button>
      <p class="hint" style="margin-top:12px">Needs YouTube connected: Sources → My channel.</p></div>`;
    return;
  }
  // The Packaging page keeps its own inputs: a scout poll redrawing it would wipe what you're typing
  if (view === "packaging" && $("thumbLab")) return;
  const d = diagnose();
  const pages = {
    dash: dashHTML, overview: channelOverviewHTML, videos: videosHTML, deep: deepHTML, audience: audienceHTML,
    video: videoPageHTML, competitors: competitorsHTML, competitor: competitorPageHTML,
    packaging: thumbsHTML,
  };
  v.innerHTML = (sectionOf(view) === "channel" ? channelMenu() : "") + pages[view](d);
  drawCharts(d);
  if (view === "packaging") drawThumbStage();
}

// The menu across the top of every Channel page
function channelMenu() {
  const on = view === "video" ? "videos" : view;
  return `<nav class="tabs subnav" aria-label="Channel">${Object.entries(CHANNEL_TABS).map(([k, label]) =>
    `<a class="tab ${k === on ? "on" : ""}" href="#channel${k === "overview" ? "" : "/" + k}">${label}</a>`).join("")}</nav>`;
}


addEventListener("resize", () => { if (view !== "ideas" && myChannel?.updated) { clearTimeout(drawCharts.t); drawCharts.t = setTimeout(() => drawCharts(diagnose()), 150); } });

$("meView").onclick = async e => {
  const r = e.target.closest("[data-me-refresh]");
  if (r) {
    // one section, or everything for the first load
    const sections = r.dataset.meRefresh && r.dataset.meRefresh !== "all" ? [r.dataset.meRefresh] : null;
    try { await api("/api/mychannel/refresh", { method: "POST", body: { sections } }); renderMeView(); startPoll(); }
    catch (err) { alert(err.message); }
  }
  const add = e.target.closest("[data-add-ch]");
  if (add) { add.disabled = true; await api("/api/channels", { method: "POST", body: { input: add.dataset.addCh, group: "Adjacent" } }); renderMeView(); }
  const t = e.target.closest("[data-topic]");
  if (t) { vidTopic = vidTopic === t.dataset.topic ? "" : t.dataset.topic; renderMeView(); }
  if (e.target.closest("[data-deep-fresh]") && openVideoId) loadDeep(openVideoId, true);
};
$("meView").onchange = e => {
  if (e.target.matches("[data-me-sort]")) { meSort = e.target.value; renderMeView(); }
  if (e.target.matches("[data-me-auto]")) try { localStorage.setItem("meAutoRefresh", e.target.checked ? "1" : "0"); } catch {}
};
// Page-load refresh of My channel: on unless switched off (remembered in this browser)
function autoRefreshMe() { try { return localStorage.getItem("meAutoRefresh") !== "0"; } catch { return true; } }
$("stopJob").onclick = () => api("/api/stop", { method: "POST" });

function startPoll() {
  clearInterval(poll);
  poll = setInterval(async () => {
    await api("/api/state");
    if (!appState.scout.running) { clearInterval(poll); loadMe(); toast(appState.scout.error ? `${appState.scout.message}: ${appState.scout.error}` : appState.scout.message, !!appState.scout.error); }
  }, 1500);
}

function toast(msg, bad = false) {
  const t = $("toast"); if (!msg) return;
  t.textContent = (bad ? "⚠ " : "✓ ") + msg; t.classList.toggle("bad", bad); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, bad ? 8000 : 4000);
}
