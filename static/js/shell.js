// Shared by every page, loaded last: which page this is, the sidebar, the job progress bar,
// polling, toasts and start-up. Each page is its own HTML file (dashboard.html, channel.html, …);
// its own scripts define renderPage(), which render() calls after the shared parts.

// ---------- pages ----------
//   /dashboard                     Dashboard
//   /channel  #live #videos #repackaging #deep #audience #video/<id>    Channel and its tabs
//   /competitors  #<UC id>         all competitors, or one channel
//   /ideas  (#sources opens the Sources drawer)      the outlier scout
//   /packaging                     test thumbnail/title variants in a mock YouTube feed
const PAGE = document.body.dataset.page;
const PAGE_NAMES = { dash: "Dashboard", channel: "Channel", competitors: "Competitors", ideas: "Ideas", packaging: "Packaging" };
const CHANNEL_TABS = { overview: "Overview", live: "Live count", videos: "Videos", repackaging: "Repackaging", deep: "Deep analysis", audience: "Audience" };

// The hash picks the view inside a page (Channel's tabs, one video, one competitor)
function route() {
  const h = location.hash.slice(1);
  openVideoId = openCompetitorId = null;
  if (PAGE === "channel") {
    const video = h.match(/^video\/([\w-]{11})$/);
    openVideoId = video ? video[1] : null;
    view = video ? "video" : CHANNEL_TABS[h] ? h : "overview";
  } else if (PAGE === "competitors") {
    const comp = h.match(/^(UC[\w-]{22})$/);
    openCompetitorId = comp ? comp[1] : null;
    view = comp ? "competitor" : "competitors";
  } else view = PAGE;
  document.title = `${CHANNEL_TABS[view] || (view === "video" ? "Video" : PAGE_NAMES[PAGE])} · Outlier Lab`;
  $("chartTip").hidden = true; scrollTo(0, 0); render();
  if (view === "video" && myChannel?.videos && deepDive?.id !== openVideoId) loadDeep(openVideoId);
}

function render() {
  renderJobRow();
  renderPage();
}

// ---------- sidebar ----------
document.querySelectorAll("[data-section]").forEach(a => {
  const on = a.dataset.section === PAGE;
  a.classList.toggle("on", on);
  if (on) a.setAttribute("aria-current", "page");
});

// ---------- job progress bar (scout, channel refresh, rescore…), along the bottom of the header ----------
function renderJobRow() {
  const sc = appState.scout || {};
  $("jobRow").hidden = !sc.running;
  const track = $("jobRow").querySelector(".jobtrack");
  track.classList.toggle("indeterminate", sc.running && sc.progress == null);   // sliding stripe until a % is known
  track.querySelector("i").style.width = sc.running && sc.progress != null ? `${Math.max(2, sc.progress * 100)}%` : "";
  $("jobPct").textContent = sc.running && sc.progress != null ? `${Math.round(sc.progress * 100)}%` : "";
  $("jobRow").title = sc.running ? sc.message || "" : "";
  $("stopJob").disabled = !!sc.cancel;
  $("stopJob").textContent = sc.cancel ? "Stopping…" : "■ Stop";
}
$("stopJob").onclick = async () => { await api("/api/stop", { method: "POST" }); startPoll(); };

function startPoll() {
  clearInterval(poll);
  poll = setInterval(async () => {
    await api("/api/state");
    if (!appState.scout.running) {
      clearInterval(poll); loadMe();
      toast(appState.scout.error ? `${appState.scout.message}: ${appState.scout.error}` : appState.scout.message, !!appState.scout.error);
    }
  }, 1500);
}

function toast(msg, bad = false) {
  const t = $("toast"); if (!msg) return;
  t.textContent = (bad ? "⚠ " : "✓ ") + msg; t.classList.toggle("bad", bad); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, bad ? 8000 : 4000);
}

// ---------- start-up ----------
// Refresh-on-load: every sidebar click is now a page load, so only refresh when the saved
// channel data is older than this (the setting in the profile menu turns it off entirely)
const AUTO_REFRESH_HOURS = 6;
function autoRefreshMe() { try { return localStorage.getItem("meAutoRefresh") !== "0"; } catch { return true; } }
const channelDataStale = () => !myChannel?.updated || Date.now() - new Date(myChannel.updated) > AUTO_REFRESH_HOURS * 36e5;

checkYouTube();
addEventListener("focus", checkYouTube);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkYouTube(); });
setInterval(() => { if (youtube && !youtube.connected) checkYouTube(); }, 20000);

addEventListener("hashchange", route);
route();

api("/api/state").then(async () => {
  await loadMe();
  if (autoRefreshMe() && channelDataStale())
    try { await api("/api/mychannel/refresh", { method: "POST", body: { auto: true } }); } catch {}
  if (appState.scout.running) startPoll();
});
