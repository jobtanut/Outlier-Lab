// Ideas page: which platform the board shows. Loaded before the other Ideas files, which ask onInstagram().
// The last choice is remembered; /ideas#youtube and /ideas#instagram open one directly.

let platform = (() => {
  const asked = location.hash.slice(1);
  if (["youtube", "instagram"].includes(asked)) return asked;
  try { return localStorage.getItem("ideasPlatform") === "instagram" ? "instagram" : "youtube"; } catch { return "youtube"; }
})();
const onInstagram = () => platform === "instagram";

// Every card on the current platform. Instagram reels take the shape YouTube cards have, so the tabs,
// filters, sorting and keyboard shortcuts work on both without knowing which one it is.
function boardCards() {
  if (!onInstagram()) return appState.signals;
  const ig = appState.instagram || { reels: [] };
  return ig.reels.map(r => ({ ...r, video_id: r.id, channel_id: r.username, channel: "@" + r.username,
    subscribers: r.followers, published: r.published_at, min_score: ig.bar }));
}
