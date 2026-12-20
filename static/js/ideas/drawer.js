// Ideas page: the Sources drawer (watched channels, Google sign-in, suggested channels, keywords).

const drawer = open => { $("drawer").classList.toggle("open", open); $("scrim").classList.toggle("open", open); };
$("openWatch").onclick = () => drawer(true);
// The profile menu's "Scout sources" link on other pages comes here as /ideas#sources
if (location.hash === "#sources") { drawer(true); history.replaceState(null, "", location.pathname); }
$("closeWatch").onclick = $("scrim").onclick = () => drawer(false);
$("addForm").onsubmit = async e => {
  e.preventDefault(); $("addMsg").textContent = "";
  try { await api("/api/channels", { method: "POST", body: { input: $("addInput").value, group: $("addGroup").value } }); $("addInput").value = ""; }
  catch (err) { $("addMsg").textContent = err.message; }
};
$("chList").onchange = e => { const c = e.target.closest("[data-ch]"); if (e.target.matches("[data-grp]"))
  api(`/api/channels/${c.dataset.ch}`, { method: "POST", body: { group: e.target.value } }); };
$("chList").onclick = e => {
  const c = e.target.closest("[data-ch]"); if (!c) return;
  const ch = appState.channels.find(x => x.id === c.dataset.ch);
  if (e.target.matches("[data-toggle]")) api(`/api/channels/${ch.id}`, { method: "POST", body: { active: !ch.active } });
  // Two-step remove on the button itself (confirm() dialogs are blocked in some browsers)
  if (e.target.matches("[data-remove]")) {
    const b = e.target;
    if (b.dataset.armed) return api(`/api/channels/${ch.id}`, { method: "DELETE" });
    b.dataset.armed = "1"; b.textContent = "Click again to remove"; b.classList.add("danger");
    setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = "Remove"; b.classList.remove("danger"); } }, 3000);
  }
};

// --- My channel: Google sign-in status ---
async function renderMe() {
  $("meBox").innerHTML = `<p class="hint">Checking…</p>`;
  let st;
  try { st = await (await fetch("/api/youtube")).json(); } catch { st = { connected: false, reason: "Server not reachable" }; }
  $("meBox").innerHTML = st.connected
    ? `<div class="ch"><div class="ch-top"><span class="ch-name">${esc(st.title)}</span>${subsPill(st.subscribers)}</div>
         <div class="ch-stats"><span>Connected · read-only</span></div>
         <div class="ch-ctl"><button data-disconnect>Disconnect</button></div></div>`
    : `<div class="ch"><div class="ch-stats"><span>${esc(st.reason)}</span></div>
         <div class="ch-ctl"><a class="btn primary" href="/oauth/start">Connect YouTube</a></div></div>`;
}
$("meBox").onclick = async e => {
  if (!e.target.matches("[data-disconnect]")) return;
  await fetch("/api/youtube/disconnect", { method: "POST" }); renderMe();
};

$("dtabs").onclick = e => {
  const t = e.target.closest("[data-dtab]"); if (!t) return;
  if (t.dataset.dtab === "me") renderMe();
  document.querySelectorAll("#dtabs .tab").forEach(b => b.classList.toggle("on", b === t));
  document.querySelectorAll("#drawer [data-panel]").forEach(p => p.hidden = p.dataset.panel !== t.dataset.dtab);
};
$("sugList").onclick = async e => {
  const c = e.target.closest("[data-sug]"); if (!c) return;
  if (e.target.matches("[data-add]"))
    await api("/api/channels", { method: "POST", body: { input: c.dataset.sug, group: c.querySelector("[data-grp]").value } });
  if (e.target.matches("[data-dismiss]")) await api(`/api/suggested/${c.dataset.sug}/dismiss`, { method: "POST" });
};
$("kwForm").onsubmit = async e => {
  e.preventDefault(); $("kwMsg").textContent = "";
  try {
    await api("/api/keywords", { method: "POST", body: { term: $("kwTerm").value, lang: $("kwLang").value, pillar: $("kwPillar").value, kind: $("kwKind").value } });
    $("kwTerm").value = "";
  } catch (err) { $("kwMsg").textContent = err.message; }
};
$("kwList").onclick = e => {
  const k = e.target.closest("[data-kw]"); if (!k) return;
  const kw = appState.keywords.find(x => String(x.id) === k.dataset.kw);
  if (e.target.matches("[data-toggle]")) api(`/api/keywords/${kw.id}`, { method: "POST", body: { active: !kw.active } });
  if (e.target.matches("[data-remove]")) api(`/api/keywords/${kw.id}`, { method: "DELETE" });
};
