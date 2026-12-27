// The tooltip (#chartTip) and the ⓘ icon that opens it.
// Explanations live behind info("…"): hover, keyboard focus or tap shows them. Results, warnings and
// loading or empty messages stay on the page.

const tipEl = () => $("chartTip");
function showTip(html, cx, cy) {
  const t = tipEl(); t.innerHTML = html; t.hidden = false;
  t.style.left = Math.max(8, Math.min(innerWidth - t.offsetWidth - 8, cx + 14)) + "px";
  t.style.top = Math.max(8, cy - t.offsetHeight - 12) + "px";
}
function hideTip() { tipEl().hidden = true; }

// Plain text in, ⓘ button out. Static HTML can use the same markup (see html/ideas.html).
function info(text) {
  if (!text) return "";
  const t = esc(text[0].toUpperCase() + text.slice(1));
  return `<button type="button" class="info" data-info="${t}" aria-label="Info: ${t}">i</button>`;
}

let infoOpen = null;   // the icon whose text is showing
function openInfo(btn) {
  infoOpen = btn;
  showTip(esc(btn.dataset.info), 0, 0);
  const t = tipEl(), r = btn.getBoundingClientRect(), above = r.top - t.offsetHeight - 8;
  t.style.left = Math.max(8, Math.min(innerWidth - t.offsetWidth - 8, r.left + r.width / 2 - t.offsetWidth / 2)) + "px";
  t.style.top = (above >= 8 ? above : r.bottom + 8) + "px";
}
function closeInfo() { if (infoOpen) { infoOpen = null; hideTip(); } }

const infoAt = e => e.target.closest?.("[data-info]");
document.addEventListener("mouseover", e => { const b = infoAt(e); if (b) openInfo(b); else closeInfo(); });
document.addEventListener("focusin", e => { const b = infoAt(e); if (b) openInfo(b); });
document.addEventListener("focusout", closeInfo);
document.addEventListener("click", e => { const b = infoAt(e); if (b) { e.preventDefault(); openInfo(b); } else closeInfo(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeInfo(); });
addEventListener("scroll", () => {   // follow the icon; close once it has scrolled away
  if (!infoOpen) return;
  const r = infoOpen.getBoundingClientRect();
  infoOpen.isConnected && r.bottom > 0 && r.top < innerHeight ? openInfo(infoOpen) : closeInfo();
}, true);
