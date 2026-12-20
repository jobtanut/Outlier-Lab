// Start-up: check YouTube, route to the page in the URL, load data. Loaded last.

checkYouTube();
addEventListener("focus", checkYouTube);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkYouTube(); });
setInterval(() => { if (youtube && !youtube.connected) checkYouTube(); }, 20000);

// ---------- routing: #dash · #videos · #video/<id> · #audience · #ideas ----------
const VIEWS = { dash: "Overview", videos: "Videos", audience: "Audience", ideas: "Ideas" };
function route() {
  const h = location.hash.slice(1), m = h.match(/^video\/([\w-]{11})$/);
  view = m ? "video" : VIEWS[h] ? h : "dash"; openVideoId = m ? m[1] : null;
  document.querySelector(".app").classList.toggle("ideas", view === "ideas");
  document.querySelectorAll("[data-view]").forEach(a => a.classList.toggle("on", a.dataset.view === (view === "video" ? "videos" : view)));
  $("pageTitle").textContent = view === "video" ? "Video" : VIEWS[view];
  document.title = `${$("pageTitle").textContent} · Outlier Lab`;
  hideTip(); scrollTo(0, 0); render();
  if (view === "video" && myChannel?.videos && deepDive?.id !== openVideoId) loadDeep(openVideoId);
}
addEventListener("hashchange", route);
route();

api("/api/state").then(async () => {
  loadMe();
  if (autoRefreshMe()) try { await api("/api/mychannel/refresh", { method: "POST", body: { auto: true } }); } catch {}
  if (appState.scout.running) startPoll();
});
