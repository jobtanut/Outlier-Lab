// Ideas page: header buttons, add-by-link, kill outdated, the Run scout menu and keyboard shortcuts.

// events
$("tabs").onclick = e => {
  const t = e.target.closest("[data-tab]"); if (!t) return;
  tab = t.dataset.tab; sel = 0; render();
};
$("chFilter").onchange = $("srcFilter").onchange = $("sort").onchange = () => { sel = 0; render(); };
for (const [key, r] of Object.entries(RANGES)) {
  $(key + "Chips").onclick = e => {
    const c = e.target.closest("[data-preset]"); if (!c) return;
    [$(key + "Min").value, $(key + "Max").value] = r.presets[+c.dataset.preset].slice(1);
    saveRanges(); sel = 0; render();
  };
  $(key + "Min").oninput = $(key + "Max").oninput = () => { saveRanges(); sel = 0; render(); };
  // Dragging a handle writes its value into the matching text box (blank at either end)
  $(key + "Slider").oninput = e => {
    const [a, b] = $(key + "Slider").querySelectorAll("input");
    if (+a.value > +b.value) (e.target === a ? a : b).value = e.target === a ? b.value : a.value;
    $(key + "Min").value = +a.value <= 0 ? "" : r.show(posToValue(r, +a.value));
    $(key + "Max").value = +b.value >= SLIDER_STEPS ? "" : r.show(posToValue(r, +b.value));
    saveRanges(); sel = 0; render();
  };
}
// Keep the header on one line: compact step by step until nothing overflows (the last step wraps it)
// order matters: spacing tightens before the name or tab counts disappear
const FIT_STEPS = ["c1", "c2", "c5", "c3", "c4", "c6"];
function fitBar() {
  const bar = document.querySelector("header .bar");
  bar.classList.remove(...FIT_STEPS);
  for (const step of FIT_STEPS) {
    if (bar.scrollWidth <= bar.clientWidth) break;
    bar.classList.add(step);
  }
}
new ResizeObserver(fitBar).observe(document.querySelector("header .bar"));

function setPanel(open) {
  $("filterPanel").hidden = !open;
  $("toggleFilters").setAttribute("aria-expanded", open);
  try { localStorage.setItem("filtersOpen", open ? "1" : ""); } catch {}
}
$("toggleFilters").onclick = () => setPanel($("filterPanel").hidden);
try { setPanel(!!localStorage.getItem("filtersOpen")); } catch {}
// --- add a video by link (from browsing YouTube's home page etc.) ---
function setAddPanel(open) {
  $("addPanel").hidden = !open;
  $("toggleAdd").setAttribute("aria-expanded", open);
  if (open) $("videoUrl").focus();
}
$("toggleAdd").onclick = () => setAddPanel($("addPanel").hidden);
async function addVideo(url) {
  $("videoMsg").textContent = "Scoring…"; $("addVideoBtn").disabled = true;
  try {
    const data = await api("/api/videos", { method: "POST", body: { url } });
    $("videoMsg").textContent = data.message; $("videoUrl").value = "";
    tab = "New"; render();
    if (data.job) startPoll();  // playlist import runs in the background
  } catch (err) { $("videoMsg").textContent = err.message; }
  finally { $("addVideoBtn").disabled = false; }
}
$("addPanel").onsubmit = e => { e.preventDefault(); addVideo($("videoUrl").value); };
// ⌘V / Ctrl+V a YouTube link anywhere outside a text box adds it straight away
document.addEventListener("paste", e => {
  if (e.target.matches("input, textarea")) return;
  const text = e.clipboardData.getData("text");
  if (!/youtu\.?be/.test(text)) return;
  setPlatform("youtube"); setAddPanel(true); $("videoUrl").value = text.trim(); addVideo(text);
});
$("kwKind").onchange = () => { $("kwPillar").hidden = $("kwKind").value === "format"; };

// Parked and Promoted: one button per tab to kill its outdated cards. Click twice to confirm.
// (Outdated New cards are killed automatically by the server.)
function renderKillOutdated() {
  const b = $("killOutdated");
  if (b.dataset.armed) return;
  const n = onInstagram() ? 0 : appState.signals.filter(s => s.status === tab && ageDays(s) > OUTDATED_DAYS).length;
  b.hidden = !n || !["Parked", "Promoted"].includes(tab);
  b.textContent = `Kill ${n} outdated in ${tab}`;
}
$("killOutdated").onclick = async () => {
  const b = $("killOutdated");
  if (!b.dataset.armed) {
    b.dataset.armed = "1"; b.textContent = `Click again to kill them`;
    setTimeout(() => { delete b.dataset.armed; renderKillOutdated(); }, 3000);
    return;
  }
  delete b.dataset.armed;
  await api("/api/signals/kill-outdated", { method: "POST", body: { status: tab } });
};

$("resetFilters").onclick = () => {
  $("srcFilter").value = $("chFilter").value = "";
  for (const k of rangeKeys()) $(k + "Min").value = $(k + "Max").value = "";
  $("sort").value = onInstagram() ? "score" : "foryou"; saveRanges(); sel = 0; render();
};
loadRanges();
$("grid").onclick = e => {
  const c = e.target.closest(".card"); if (!c) return;
  sel = +c.dataset.i;
  const b = e.target.closest("[data-act]");
  if (b) setStatus(c.dataset.id, b.dataset.act); else render();
};
// --- Run scout ▾: tick any mix of Channels / Topics / Formats ---
const SCOPE_NAMES = { channels: "Channels", keywords: "Topics", formats: "Formats" };
const scopeBoxes = () => [...$("scopeMenu").querySelectorAll("input")];
const selectedScopes = () => scopeBoxes().filter(i => i.checked).map(i => i.value);
function updateScope() {
  const s = selectedScopes();
  const text = s.length === 3 ? "All" : s.length ? s.map(k => SCOPE_NAMES[k]).join(" + ") : "None";
  $("scopeLabel").textContent = text;
  $("scoutScope").title = "Scout: " + text;
  $("runScout").disabled = !!appState.scout?.running || !(onInstagram() || s.length);
  try { localStorage.setItem("scoutScopes", JSON.stringify(s)); } catch {}
  fitBar();
}
function setScopeMenu(open) {
  const m = $("scopeMenu"), r = $("scoutScope").getBoundingClientRect();
  m.hidden = !open; $("scoutScope").setAttribute("aria-expanded", open);
  if (open) { m.style.top = `${r.bottom + 6}px`; m.style.right = `${Math.max(8, innerWidth - r.right)}px`; }
}
$("scoutScope").onclick = e => { e.stopPropagation(); setScopeMenu($("scopeMenu").hidden); };
$("scopeMenu").onchange = updateScope;
document.addEventListener("click", e => { if (!$("scopeMenu").hidden && !$("scopeMenu").contains(e.target)) setScopeMenu(false); });
document.addEventListener("keydown", e => { if (e.key === "Escape") setScopeMenu(false); });
addEventListener("resize", () => setScopeMenu(false));
$("runScout").onclick = async () => {
  setScopeMenu(false);
  if (onInstagram()) return runInstagramScout();
  await api("/api/scout", { method: "POST", body: { scopes: selectedScopes() } }); startPoll();
};
try {  // remember the ticks; carry over the old single-choice setting once
  const saved = JSON.parse(localStorage.getItem("scoutScopes") || "null")
    ?? ({ all: null, channels: ["channels"], keywords: ["keywords"], formats: ["formats"] })[localStorage.getItem("scoutScope")];
  if (saved) scopeBoxes().forEach(i => i.checked = saved.includes(i.value));
} catch {}
updateScope();


document.addEventListener("keydown", e => {
  if (e.target.matches("input, select") || e.metaKey || e.ctrlKey) return;
  if ($("drawer").classList.contains("open")) return;
  const items = visible(), s = items[sel];
  const k = e.key.toLowerCase();
  if (k === "arrowright" || k === "j") { sel = Math.min(sel + 1, items.length - 1); render(); }
  else if (k === "arrowleft" || k === "k") { sel = Math.max(sel - 1, 0); render(); }
  else if (!s) return;
  else if (k === "p" && tab !== "Promoted" && tab !== "Killed") setStatus(s.video_id, "Promoted");
  else if (k === "l" && tab !== "Parked" && tab !== "Killed") setStatus(s.video_id, "Parked");
  else if (k === "x" && tab !== "Killed") setStatus(s.video_id, "Killed");
  else if (k === "u" && tab !== "New") setStatus(s.video_id, "New");
  else if (k === "o") window.open(s.url, "_blank");
  else return;
  document.querySelector(".card.sel")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
});
