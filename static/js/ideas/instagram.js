// Ideas page: the Instagram side. The platform switch, reel cards, and the watched creators in Sources.

function setPlatform(next) {
  if (next !== platform) {
    platform = next; sel = 0;
    try { localStorage.setItem("ideasPlatform", platform); } catch {}
    $("chFilter").value = "";
    loadRanges();
  }
  const ig = onInstagram();
  document.body.dataset.platform = platform;
  document.querySelectorAll("[data-platform].tab").forEach(b => {
    b.classList.toggle("on", b.dataset.platform === platform);
    b.setAttribute("aria-pressed", b.dataset.platform === platform);
  });
  document.querySelectorAll('[data-only="youtube"]').forEach(el => el.hidden = ig);
  // Fit is worked out from your YouTube audience, so those two sorts mean nothing here
  for (const o of $("sort").options) if (["foryou", "fit"].includes(o.value)) o.hidden = o.disabled = ig;
  $("sort").value = ig ? "score" : "foryou";
  $("chLabel").textContent = ig ? "Creator" : "Channel";
  $("subsLabel").textContent = ig ? "Followers" : "Subs";
  $("toggleAdd").hidden = $("scoutScope").hidden = ig;
  if (ig) setAddPanel(false);
  $("openWatch").title = ig ? "Instagram creators" : "Sources, keywords & YouTube connection";
  $("drawerTitle").textContent = ig ? "Instagram creators" : "Channels & keywords";
  $("dtabs").hidden = ig;
  const panel = ig ? "ig" : document.querySelector("#dtabs .tab.on").dataset.dtab;
  document.querySelectorAll("#drawer [data-panel]").forEach(p => p.hidden = p.dataset.panel !== panel);
}
$("platform").onclick = e => {
  const b = e.target.closest("[data-platform]"); if (!b) return;
  setPlatform(b.dataset.platform); render();
};

// ---------- scouting ----------
async function runInstagramScout() {
  if (!appState.instagram?.accounts.some(a => a.active)) return drawer(true);   // nobody to read yet
  try { await api("/api/instagram/scout", { method: "POST" }); startPoll(); }
  catch (err) { toast(err.message, true); }
}

function renderInstagramInfo() {
  const sc = appState.scout || {}, ig = appState.instagram; if (!ig) return;
  const mine = sc.message?.startsWith("Instagram") || sc.job === "instagram";
  $("statusLine").innerHTML = sc.running ? esc(sc.message)
    : (ig.last_run ? `Last run ${new Date(ig.last_run).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · ${esc(ig.message.replace(/^Instagram: /, ""))}`
      : "Not run yet") + (sc.error && (mine || sc.message === "Job failed") ? ` · <span class="err">${esc(sc.error)}</span>` : "");
  $("rules").textContent = `${ig.accounts.filter(a => a.active).length} creators · reels from the last ${ig.days} days · `
    + `bar ${ig.bar}× the creator's median reel views`;
}

const instagramEmpty = () => appState.instagram?.accounts.length ? "Run the scout to check your creators for reels that beat their usual views."
  : "Add the creators you want to watch in Sources, then run the scout.";

// ---------- cards ----------
const followersPill = n => subsPill(n).replace(" subs<", " followers<");

function reelCard(s, i) {
  const n = x => Math.round(x).toLocaleString("en-US");
  const lines = s.caption.split("\n").map(l => l.trim()).filter(Boolean);
  return `<article class="card ${i === sel ? "sel" : ""}" data-id="${s.id}" data-i="${i}">
    <a class="thumb reel" href="${esc(s.url)}" target="_blank" rel="noopener" aria-label="Open the reel on Instagram">
      <img loading="lazy" src="/ig-cover/${s.id}.jpg" alt="" onerror="this.remove()">
    </a>
    <div class="body">
      <div class="title-row">
        <h3 class="title" title="${esc(s.caption)}"><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(lines[0] || "No caption")}</a></h3>
        <span class="score ${tier(s.score)}" title="${n(s.views)} views ÷ ${n(s.median_views)} usual (median of the reels before it) = ${s.score.toFixed(2)}× · needs ${s.min_score}×">${s.score.toFixed(1)}×<small>bar ${s.min_score}×</small></span>
      </div>
      <div class="meta">
        <span><b>${esc(s.channel)}</b></span>
        ${followersPill(s.followers)}
        <span>${fmt(s.views)} views</span>
      </div>
      <div class="meta">
        <span>usual ${fmt(s.median_views)}</span>
        <span>${ageDays(s)} days</span>
        <span><b>${fmtRate(vph(s))}</b> views/hr</span>
      </div>
      <div class="meta">
        ${s.likes == null ? "" : `<span>${fmt(s.likes)} likes</span>`}
        ${s.comments == null ? "" : `<span>${fmt(s.comments)} comments</span>`}
        ${killedPill(s)}
      </div>
    </div>
    ${cardActions(s)}
  </article>`;
}

// ---------- watched creators (Sources) ----------
function renderInstagramAccounts() {
  const list = appState.instagram?.accounts || [];
  $("igList").innerHTML = list.length ? list.map(a => `
    <div class="ch ${a.active ? "" : "off"}" data-ig="${a.username}">
      <div class="ch-top">
        <a class="ch-name" href="https://www.instagram.com/${a.username}/" target="_blank" rel="noopener" style="color:inherit">@${a.username}</a>
        ${followersPill(a.followers)}
      </div>
      <div class="ch-stats">
        <span>${esc(a.name)}</span>
        <span>usual ${fmt(a.median_views)} views</span>
        ${a.last_checked && a.baseline_reels <= 10 ? `<span>⚠︎ only ${a.baseline_reels} reels to compare</span>` : ""}
        <span>${a.last_checked ? "checked " + ago(a.last_checked) : "not checked yet"}</span>
      </div>
      ${a.error ? `<div class="msg">${esc(a.error)}</div>` : ""}
      <div class="ch-ctl">
        <button data-toggle>${a.active ? "Pause" : "Resume"}</button>
        <button data-remove>Remove</button>
      </div>
    </div>`).join("") : `<p class="hint">No creators yet.</p>`;
}
$("igForm").onsubmit = async e => {
  e.preventDefault();
  $("igMsg").textContent = "Checking…"; $("igAdd").disabled = true;
  try {
    const data = await api("/api/instagram/accounts", { method: "POST", body: { input: $("igInput").value } });
    $("igInput").value = ""; $("igMsg").textContent = data.problems.join(". ");
    toast(data.message);
  } catch (err) { $("igMsg").textContent = err.message; }
  finally { $("igAdd").disabled = false; }
};
$("igList").onclick = e => {
  const c = e.target.closest("[data-ig]"); if (!c) return;
  const a = appState.instagram.accounts.find(x => x.username === c.dataset.ig), path = `/api/instagram/accounts/${a.username}`;
  if (e.target.matches("[data-toggle]")) api(path, { method: "POST", body: { active: !a.active } });
  if (e.target.matches("[data-remove]")) {   // two-step, like the YouTube watchlist
    const b = e.target;
    if (b.dataset.armed) return api(path, { method: "DELETE" });
    b.dataset.armed = "1"; b.textContent = "Click again to remove"; b.classList.add("danger");
    setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = "Remove"; b.classList.remove("danger"); } }, 3000);
  }
};

setPlatform(platform);
