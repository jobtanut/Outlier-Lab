// Profile menu (top right) and the YouTube connection check.

// ---------- YouTube connection: checked on load, when the tab regains focus, and every 20 s while disconnected ----------
let youtube = null;
async function checkYouTube() {
  let st; try { st = await (await fetch("/api/youtube")).json(); } catch { return; }
  const was = youtube; youtube = st;
  if (was && !was.connected && st.connected) {  // just reconnected: pull fresh numbers
    try { await api("/api/mychannel/refresh", { method: "POST", body: { sections: null } }); startPoll(); } catch {}
  }
  if (!was || was.connected !== st.connected) render();
  renderProfile();
}

// ---------- profile menu (top right): channel, connection, settings ----------
const THEMES = ["system", "light", "dark"];
const theme = () => { try { return localStorage.getItem("theme") || "system"; } catch { return "system"; } };
function applyTheme(t) {
  if (t === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  try { localStorage.setItem("theme", t); } catch {}
}
applyTheme(theme());
function renderProfile() {
  const on = youtube?.connected, name = on ? youtube.title : myChannel?.title || "Channel";
  const av = (el, big) => { el.className = `avatar${big ? " big" : ""}${youtube && !on ? " off" : ""}`;
    el.style.backgroundImage = on && youtube.avatar ? `url("${youtube.avatar}")` : ""; el.textContent = on && youtube.avatar ? "" : name.slice(0, 1).toUpperCase(); };
  av($("avatar")); $("profileName").textContent = name;
  const m = $("profileMenu"); if (m.hidden) return;
  m.innerHTML = `<div class="pm-head"><span id="pmAvatar"></span><div><b>${esc(name)}</b>
      <small>${on ? `${esc(youtube.handle || "")}${youtube.handle ? " · " : ""}${fmt(youtube.subscribers)} subscribers` : "YouTube not connected"}</small></div></div>
    <div class="pm-status ${on ? "" : "off"}"><i></i>${on ? "Connected to YouTube · read-only" : esc(youtube?.reason || "Checking…")}</div>
    <div class="pm-sec">Profile</div>
    ${on ? `<a class="pm-item" href="https://www.youtube.com/channel/${youtube.channel_id}" target="_blank" rel="noopener">Open channel on YouTube <span>↗</span></a>
      <a class="pm-item" href="https://studio.youtube.com/channel/${youtube.channel_id}" target="_blank" rel="noopener">YouTube Studio <span>↗</span></a>` : ""}
    <a class="pm-item" href="/oauth/start">${on ? "Reconnect YouTube" : "Connect YouTube"}</a>
    ${on ? `<button class="pm-item danger" data-pm-disconnect>Disconnect</button>` : ""}
    <div class="pm-sec">Settings</div>
    <label class="pm-item" title="Reloading the page refreshes every channel section (~10 API units)">Refresh data on page load
      <input type="checkbox" data-pm-auto ${autoRefreshMe() ? "checked" : ""}></label>
    <div class="pm-item">Theme <span class="seg">${THEMES.map(t => `<button data-pm-theme="${t}" class="${t === theme() ? "on" : ""}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("")}</span></div>
    <button class="pm-item" data-pm-sources>Scout sources &amp; keywords <span>→</span></button>`;
  av($("pmAvatar"), true);
}
function setProfileMenu(open) {
  const m = $("profileMenu"), r = $("profileBtn").getBoundingClientRect();
  m.hidden = !open; $("profileBtn").setAttribute("aria-expanded", open);
  if (open) { m.style.top = `${r.bottom + 8}px`; m.style.right = `${Math.max(8, innerWidth - r.right)}px`; renderProfile(); }
}
$("profileBtn").onclick = e => { e.stopPropagation(); setProfileMenu($("profileMenu").hidden); };
// composedPath: a click that re-renders the menu (theme buttons) still counts as inside it
document.addEventListener("click", e => { if (!$("profileMenu").hidden && !e.composedPath().includes($("profileMenu"))) setProfileMenu(false); });
document.addEventListener("keydown", e => { if (e.key === "Escape") setProfileMenu(false); });
addEventListener("resize", () => setProfileMenu(false));
$("profileMenu").onclick = async e => {
  const t = e.target.closest("[data-pm-theme]");
  if (t) { applyTheme(t.dataset.pmTheme); renderProfile(); render(); return; }
  if (e.target.closest("[data-pm-sources]")) { setProfileMenu(false); PAGE === "ideas" ? drawer(true) : location.href = "/ideas#sources"; return; }
  const d = e.target.closest("[data-pm-disconnect]");
  if (d) {
    if (!d.dataset.armed) { d.dataset.armed = "1"; d.textContent = "Click again to disconnect"; return; }
    await fetch("/api/youtube/disconnect", { method: "POST" }); youtube = null; checkYouTube();
  }
};
$("profileMenu").onchange = e => {
  if (e.target.matches("[data-pm-auto]")) try { localStorage.setItem("meAutoRefresh", e.target.checked ? "1" : "0"); } catch {}
};
