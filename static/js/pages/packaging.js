// Packaging (/packaging): test up to 3 thumbnail + title variants inside a mock YouTube feed
// made of your Promoted scout outliers. One variant shows at a time; Shuffle picks another.
// Nothing is uploaded or saved: images stay in this page (FileReader) and are gone on reload.

const LAYOUTS = { home: "Home", search: "Search", upnext: "Up next", mobile: "Mobile" };
const FEED_SIZE = { home: 12, search: 7, upnext: 12, mobile: 6 };
const thumbLab = {
  variants: [0, 1, 2].map(() => ({ img: null, title: "" })),
  on: 0,                 // the variant on screen
  layout: "home",
  dark: true,            // YouTube's dark theme
  mark: false,           // outline your video, to find it quickly
  seed: 1,               // which outliers sit around you and where you land; Shuffle feed changes it
  length: "",            // your video's length as typed, e.g. 12:40
  avatars: null,         // {channel_id: url}, loaded once
};
const VARIANT_NAMES = ["A", "B", "C"];

// ---------- feed data ----------
const promoted = () => appState.signals.filter(s => s.status === "Promoted");

// Same seed → same order, so switching variants or layouts keeps the neighbours still
function seeded(list, seed) {
  let x = seed * 9301 + 49297;
  const rnd = () => (x = (x * 9301 + 49297) % 233280) / 233280;
  return list.map(v => [rnd(), v]).sort((a, b) => a[0] - b[0]).map(p => p[1]);
}

async function loadAvatars() {
  if (thumbLab.avatars) return;
  thumbLab.avatars = {};
  const ids = [...new Set(promoted().map(s => s.channel_id))];
  try { thumbLab.avatars = await getJSON("/api/avatars?ids=" + ids.join(",")); } catch {}
  drawThumbStage();
}

// YouTube's own wording: "3 weeks ago", "1.2M views"
function ytAgo(iso) {
  const d = (Date.now() - new Date(iso)) / 864e5;
  const [n, u] = d < 1 ? [Math.max(1, Math.round(d * 24)), "hour"] : d < 7 ? [Math.round(d), "day"] : d < 30 ? [Math.round(d / 7), "week"]
    : d < 365 ? [Math.round(d / 30), "month"] : [Math.round(d / 365), "year"];
  return `${n} ${u}${n > 1 ? "s" : ""} ago`;
}
const ytViews = n => (n >= 1e9 ? (n / 1e9).toFixed(1).replace(/\.0$/, "") + "B" : n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M"
  : n >= 1e3 ? (n >= 1e4 ? Math.round(n / 1e3) : (n / 1e3).toFixed(1).replace(/\.0$/, "")) + "K" : n) + " views";

// Your card: the variant on screen, your channel, your usual views and length
function myCard() {
  const v = thumbLab.variants[thumbLab.on], vids = myChannel.videos || [];
  const secs = parseLength(thumbLab.length) ?? (medOf(vids, x => x.seconds) || 600);
  return { mine: true, title: v.title || "Your title goes here", img: v.img, channel: myChannel.title, avatar: youtube?.avatar,
    views: medOf(vids.filter(x => ageDays(x) >= 7), x => x.views) || 1000, when: "1 day ago", seconds: secs };
}
function parseLength(t) {
  const p = String(t).trim().split(":").map(Number);
  if (!t || p.some(isNaN)) return null;
  return p.reduce((a, n) => a * 60 + n, 0);
}

// Their cards plus yours, at a position that moves with the seed (never first: nobody's video is always top-left)
function feedItems() {
  const n = FEED_SIZE[thumbLab.layout], theirs = seeded(promoted(), thumbLab.seed).slice(0, n - 1).map(s => ({
    title: s.title, img: `https://i.ytimg.com/vi/${s.video_id}/hq720.jpg`, small: `https://i.ytimg.com/vi/${s.video_id}/hqdefault.jpg`,
    channel: s.channel, avatar: thumbLab.avatars?.[s.channel_id], views: s.views, when: ytAgo(s.published_at || s.published), seconds: s.seconds,
    href: s.url,
  }));
  const at = 1 + (thumbLab.seed * 7) % Math.min(5, theirs.length || 1);
  theirs.splice(at, 0, myCard());
  return theirs;
}

// ---------- one video in each layout ----------
function ytThumb(x, cls = "") {
  // hq720 is sharp but missing on some videos: YouTube then sends a 120px grey placeholder
  // (not an error), so fall back on size as well as on error. hqdefault is 4:3 with bars, which cover-crop removes.
  const back = x.small ? `onerror="this.onerror=null;this.src='${x.small}'" onload="if(this.naturalWidth<=120)this.src='${x.small}'"` : "";
  const img = x.img ? `<img src="${esc(x.img)}" alt="" ${back}>`
    : `<div class="yt-empty">Drop a 1280×720 thumbnail</div>`;
  return `<div class="yt-thumb ${cls}">${img}<span class="yt-dur">${dur(x.seconds)}</span></div>`;
}
function ytAvatar(x, size) {
  return x.avatar ? `<img class="yt-av" style="width:${size}px;height:${size}px" src="${esc(x.avatar)}" alt="">`
    : `<span class="yt-av blank" style="width:${size}px;height:${size}px">${esc((x.channel || "?").trim()[0] || "?")}</span>`;
}
const ytMeta = x => `${ytViews(x.views)} • ${x.when}`;
const wrap = (x, inner, cls) => x.mine ? `<div class="${cls} mine">${inner}</div>`
  : `<a class="${cls}" href="${esc(x.href)}" target="_blank" rel="noopener">${inner}</a>`;

const homeCard = x => wrap(x, `${ytThumb(x)}
  <div class="yt-info">${ytAvatar(x, 36)}<div><div class="yt-title">${esc(x.title)}</div>
    <div class="yt-sub">${esc(x.channel)}</div><div class="yt-sub">${ytMeta(x)}</div></div></div>`, "yt-home");

const searchRow = x => wrap(x, `${ytThumb(x)}
  <div><div class="yt-title">${esc(x.title)}</div><div class="yt-sub">${ytMeta(x)}</div>
    <div class="yt-ch">${ytAvatar(x, 24)}<span class="yt-sub">${esc(x.channel)}</span></div></div>`, "yt-search");

const nextRow = x => wrap(x, `${ytThumb(x)}
  <div><div class="yt-title">${esc(x.title)}</div><div class="yt-sub">${esc(x.channel)}</div><div class="yt-sub">${ytMeta(x)}</div></div>`, "yt-next");

const mobileCard = x => wrap(x, `${ytThumb(x)}
  <div class="yt-info">${ytAvatar(x, 36)}<div><div class="yt-title">${esc(x.title)}</div>
    <div class="yt-sub">${esc(x.channel)} • ${ytMeta(x)}</div></div></div>`, "yt-mobile");

function stageHTML() {
  if (!promoted().length) return `<p class="hint">No Promoted outliers yet. Promote a few on the Ideas page and they'll fill this feed.</p>`;
  const items = feedItems(), L = thumbLab.layout;
  const body = L === "home" ? `<div class="yt-grid">${items.map(homeCard).join("")}</div>`
    : L === "search" ? `<div class="yt-results">${items.map(searchRow).join("")}</div>`
    : L === "upnext" ? `<div class="yt-watch"><div class="yt-player"><span>▶</span></div><div class="yt-side">${items.map(nextRow).join("")}</div></div>`
    : `<div class="yt-phone"><div class="yt-phone-feed">${items.map(mobileCard).join("")}</div></div>`;
  return `<div class="yt ${thumbLab.dark ? "dark" : "light"} ${thumbLab.mark ? "marked" : ""}">${body}</div>`;
}

// ---------- the controls ----------
function slotHTML(v, i) {
  const n = v.title.length;
  return `<div class="tslot ${i === thumbLab.on ? "on" : ""}" data-slot="${i}">
    <div class="tslot-h"><button class="tslot-name" data-show="${i}" title="Show variant ${VARIANT_NAMES[i]}">${VARIANT_NAMES[i]}</button>
      ${v.img || v.title ? `<button class="link-btn" data-clear="${i}">Clear</button>` : ""}</div>
    <label class="tdrop" title="Click, drop or paste an image">
      ${v.img ? `<img src="${esc(v.img)}" alt="">` : `<span>Drop, paste or click<br><small>1280×720 image</small></span>`}
      <input type="file" accept="image/*" data-file="${i}" hidden></label>
    <input class="ctl" data-title="${i}" maxlength="100" placeholder="Title ${VARIANT_NAMES[i]}" value="${esc(v.title)}">
    <small class="tcount ${n > 70 ? "warn" : ""}" data-count="${i}">${n}/100${n > 70 ? " · may cut off in the feed" : ""}</small>
  </div>`;
}

function thumbsHTML() {
  loadAvatars();
  const filled = thumbLab.variants.filter(v => v.img || v.title).length;
  return `<div id="thumbLab">
  <div class="me-head"><h2>Packaging test</h2>${info(`Your variant against ${promoted().length} Promoted outliers. Nothing is saved.`)}</div>
  <div class="box"><div class="tslots">${thumbLab.variants.map(slotHTML).join("")}</div>
    <div class="tbar">
      <span class="seg">${Object.entries(LAYOUTS).map(([k, l]) => `<button class="${k === thumbLab.layout ? "on" : ""}" data-layout="${k}">${l}</button>`).join("")}</span>
      <button class="btn" data-shuffle ${filled < 2 ? "disabled title='Fill at least two variants'" : ""}>⇄ Shuffle variant</button>
      <button class="btn" data-reseed>↻ Shuffle feed</button>
      <span class="spacer"></span>
      <label class="field">Length <input class="ctl tlen" data-length placeholder="${dur(medOf(myChannel.videos || [], x => x.seconds) || 600)}" value="${esc(thumbLab.length)}"></label>
      <button class="btn" data-dark title="Switch YouTube between dark and light">${thumbLab.dark ? "☾ Dark" : "☀ Light"}</button>
      <label class="field"><input type="checkbox" data-mark ${thumbLab.mark ? "checked" : ""}> Outline mine</label>
    </div></div>
  <div class="tnow" id="thumbNow"></div>
  <div id="thumbStage"></div></div>`;
}

function drawThumbStage() {
  if (!$("thumbStage")) return;
  $("thumbStage").innerHTML = stageHTML();
  $("thumbNow").innerHTML = `Showing <b>${VARIANT_NAMES[thumbLab.on]}</b> in ${LAYOUTS[thumbLab.layout]} ${info("Scan the feed for a second: does yours pull your eye first?")}`;
}
function redrawThumbs() {
  const keep = document.activeElement?.dataset?.title;
  $("thumbLab").outerHTML = thumbsHTML();
  drawThumbStage();
  if (keep != null) { const el = document.querySelector(`[data-title="${keep}"]`); el?.focus(); el?.setSelectionRange(el.value.length, el.value.length); }
}

// ---------- reading an image (file picker, drop, paste) ----------
function readImage(file, i) {
  if (!file || !file.type.startsWith("image/")) return;
  const r = new FileReader();
  r.onload = () => { thumbLab.variants[i].img = r.result; thumbLab.on = i; redrawThumbs(); };
  r.readAsDataURL(file);
}

document.addEventListener("click", e => {
  if (view !== "packaging") return;
  const t = e.target;
  const show = t.closest("[data-show]"), clear = t.closest("[data-clear]"), lay = t.closest("[data-layout]");
  if (show) { thumbLab.on = +show.dataset.show; redrawThumbs(); }
  if (clear) { thumbLab.variants[+clear.dataset.clear] = { img: null, title: "" }; redrawThumbs(); }
  if (lay) { thumbLab.layout = lay.dataset.layout; redrawThumbs(); }
  const dark = t.closest("[data-dark]");
  if (dark) { thumbLab.dark = !thumbLab.dark; dark.textContent = thumbLab.dark ? "☾ Dark" : "☀ Light"; drawThumbStage(); }
  if (t.closest("[data-reseed]")) { thumbLab.seed = 1 + Math.floor(Math.random() * 9999); drawThumbStage(); }
  if (t.closest("[data-shuffle]")) {
    const options = thumbLab.variants.map((v, i) => i).filter(i => i !== thumbLab.on && (thumbLab.variants[i].img || thumbLab.variants[i].title));
    if (options.length) { thumbLab.on = options[Math.floor(Math.random() * options.length)]; redrawThumbs(); }
  }
  if (t.closest(".yt .mine")) e.preventDefault();
  // clicking a slot (not its controls) makes it the one on screen
  const slot = t.closest("[data-slot]");
  if (slot && !t.closest("input, button, label") && +slot.dataset.slot !== thumbLab.on) { thumbLab.on = +slot.dataset.slot; redrawThumbs(); }
});
document.addEventListener("input", e => {
  if (view !== "packaging") return;
  const t = e.target;
  if (t.dataset.title != null) {
    const i = +t.dataset.title, n = t.value.length;
    thumbLab.variants[i].title = t.value;
    const c = document.querySelector(`[data-count="${i}"]`);
    c.textContent = `${n}/100${n > 70 ? " · may cut off in the feed" : ""}`; c.classList.toggle("warn", n > 70);
    if (thumbLab.on !== i) { thumbLab.on = i; document.querySelectorAll(".tslot").forEach(s => s.classList.toggle("on", +s.dataset.slot === i)); }
    drawThumbStage();
  }
  if (t.matches("[data-length]")) { thumbLab.length = t.value; drawThumbStage(); }
});
document.addEventListener("change", e => {
  if (view !== "packaging") return;
  const t = e.target;
  if (t.dataset.file != null) readImage(t.files[0], +t.dataset.file);
  if (t.matches("[data-mark]")) { thumbLab.mark = t.checked; drawThumbStage(); }
});
document.addEventListener("dragover", e => { if (view === "packaging" && e.target.closest(".tdrop")) { e.preventDefault(); e.target.closest(".tdrop").classList.add("over"); } });
document.addEventListener("dragleave", e => e.target.closest?.(".tdrop")?.classList.remove("over"));
document.addEventListener("drop", e => {
  const drop = view === "packaging" && e.target.closest(".tdrop");
  if (!drop) return;
  e.preventDefault();
  readImage(e.dataTransfer.files[0], +drop.closest("[data-slot]").dataset.slot);
});
// Paste an image anywhere on the page: it goes into the variant on screen
document.addEventListener("paste", e => {
  if (view !== "packaging") return;
  const file = [...(e.clipboardData?.files || [])].find(f => f.type.startsWith("image/"));
  if (file) { e.preventDefault(); readImage(file, thumbLab.on); }
});

PAGES.packaging = thumbsHTML;
