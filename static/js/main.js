// Start-up: check YouTube, route to the page in the URL, load data. Loaded last.

checkYouTube();
addEventListener("focus", checkYouTube);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkYouTube(); });
setInterval(() => { if (youtube && !youtube.connected) checkYouTube(); }, 20000);

// ---------- routing ----------
// Sidebar sections and the pages inside them:
//   #dash                          Dashboard
//   #channel, #channel/<tab>       Channel: overview · videos · deep · audience
//   #video/<id>                    one of your videos (inside Channel)
//   #competitors, #competitor/<id> Competitors: all of them, or one channel
//   #ideas                         Ideas (outlier scout)
//   #packaging                     Packaging: test thumbnail/title variants in a mock YouTube feed
const SECTIONS = { dash: "Dashboard", channel: "Channel", competitors: "Competitors", ideas: "Ideas", packaging: "Packaging" };
const CHANNEL_TABS = { overview: "Overview", videos: "Videos", deep: "Deep analysis", audience: "Audience" };
const OLD_HASHES = { videos: "channel/videos", audience: "channel/audience", thumbs: "packaging" };   // links from before the Channel section

function sectionOf(v) {
  return v in CHANNEL_TABS || v === "video" ? "channel" : v === "competitor" ? "competitors" : v;
}

function route() {
  let h = location.hash.slice(1);
  if (OLD_HASHES[h]) { location.replace("#" + OLD_HASHES[h]); return; }
  const video = h.match(/^video\/([\w-]{11})$/), comp = h.match(/^competitor\/(UC[\w-]{22})$/), tab = h.match(/^channel(?:\/(\w+))?$/);
  openVideoId = video ? video[1] : null;
  openCompetitorId = comp ? comp[1] : null;
  view = video ? "video" : comp ? "competitor" : tab ? (CHANNEL_TABS[tab[1]] ? tab[1] : "overview") : SECTIONS[h] ? h : "dash";

  const section = sectionOf(view);
  document.querySelector(".app").classList.toggle("ideas", view === "ideas");
  document.querySelectorAll("[data-section]").forEach(a => a.classList.toggle("on", a.dataset.section === section));
  $("pageTitle").textContent = SECTIONS[section];
  document.title = `${CHANNEL_TABS[view] || (view === "video" ? "Video" : SECTIONS[section])} · Outlier Lab`;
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
