// Ideas page: subscriber and video-length range filters (quick picks, slider, text boxes).

// --- range filters (subscribers, video length): quick picks + slider + text boxes ---
// All three stay in sync. Max is exclusive so quick-pick ranges don't overlap.
// A slider at its far left means "no minimum", at its far right "no maximum".
const SLIDER_STEPS = 1000;
// "50k", "1.2M", "250000" → number; "" → null; anything else → NaN
function parseSubs(text) {
  const m = String(text).trim().replace(/,/g, "").match(/^(\d+(?:\.\d+)?)\s*([km]?)$/i);
  if (!String(text).trim()) return null;
  if (!m) return NaN;
  return +m[1] * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] || 1);
}
// Minutes: "15", "15m", "90 min", "1h", "1h30", "1.5h", "1:30" → number; "" → null; else NaN
function parseMinutes(text) {
  const t = String(text).trim().toLowerCase().replace(/\s+/g, "");
  if (!t) return null;
  let m = t.match(/^(\d+):(\d{1,2})$/);
  if (m) return +m[1] * 60 + +m[2];
  m = t.match(/^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)(?:m|min|mins)?)?$/);
  return m && (m[1] || m[2]) ? (+m[1] || 0) * 60 + (+m[2] || 0) : NaN;
}
// Two significant figures, so slider values read like 12K or 1.2M rather than 12,347
const nice = n => { const p = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1); return Math.round(n / p) * p; };

const RANGES = {
  subs: {
    parse: parseSubs, show: n => fmt(n), value: s => s.subscribers,
    scale: "log", from: 1e3, to: 1e7,            // slider spans 1K … 10M subscribers
    presets: [["All", "", ""], ["Under 10K", "", "10K"], ["10K–100K", "10K", "100K"],
      ["100K–300K", "100K", "300K"], ["300K+", "300K", ""]],
  },
  len: {
    parse: parseMinutes, show: m => String(Math.round(m)), value: s => s.seconds / 60,
    scale: "linear", from: 0, to: 120,           // slider spans 0 … 120 minutes
    presets: [["All", "", ""], ["Under 10 min", "", "10"], ["10–20", "10", "20"],
      ["20–40", "20", "40"], ["40+", "40", ""]],
  },
};

const rangeKeys = () => onInstagram() ? ["subs"] : Object.keys(RANGES);   // Meta doesn't give a reel's length
const rangeStore = () => onInstagram() ? "rangesInstagram" : "ranges";    // each platform keeps its own

function posToValue(r, p) {
  const f = p / SLIDER_STEPS;
  return r.scale === "log" ? nice(r.from * (r.to / r.from) ** f) : Math.round(r.from + (r.to - r.from) * f);
}
function valueToPos(r, v, end) {
  if (v == null) return end === "lo" ? 0 : SLIDER_STEPS;
  const f = r.scale === "log" ? (v <= r.from ? 0 : Math.log(v / r.from) / Math.log(r.to / r.from)) : (v - r.from) / (r.to - r.from);
  return Math.round(Math.min(1, Math.max(0, f)) * SLIDER_STEPS);
}
// [lo, hi] from the text boxes (null = no limit); flags boxes it can't read
function rangeOf(key) {
  const r = RANGES[key], lo = r.parse($(key + "Min").value), hi = r.parse($(key + "Max").value);
  $(key + "Min").classList.toggle("bad", Number.isNaN(lo));
  $(key + "Max").classList.toggle("bad", Number.isNaN(hi));
  return [Number.isNaN(lo) ? null : lo, Number.isNaN(hi) ? null : hi];
}
function inRange(key, s) {
  const [lo, hi] = rangeOf(key), v = RANGES[key].value(s);
  return (lo == null || v >= lo) && (hi == null || v < hi);
}
function syncSlider(key) {
  const [lo, hi] = rangeOf(key), [a, b] = $(key + "Slider").querySelectorAll("input");
  a.value = valueToPos(RANGES[key], lo, "lo");
  b.value = valueToPos(RANGES[key], hi, "hi");
  a.style.zIndex = +a.value > SLIDER_STEPS * 0.9 ? 2 : "";  // keep the min handle grabbable near the right end
  $(key + "Slider").querySelector("i").style.cssText = `left:${a.value / 10}%;right:${100 - b.value / 10}%`;
}
function renderChips() {
  for (const [key, r] of Object.entries(RANGES)) {
    const [lo, hi] = rangeOf(key);
    $(key + "Chips").innerHTML = r.presets.map(([label, a, b], i) =>
      `<button class="chip ${r.parse(a) === lo && r.parse(b) === hi ? "on" : ""}" data-preset="${i}">${label}</button>`).join("");
    syncSlider(key);
  }
}
function saveRanges() {
  const out = Object.fromEntries(Object.keys(RANGES).map(k => [k, [$(k + "Min").value, $(k + "Max").value]]));
  try { localStorage.setItem(rangeStore(), JSON.stringify(out)); } catch {}
}
function loadRanges() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(rangeStore()) || "{}");
    const old = localStorage.getItem("subsRange");  // from before length existed
    if (old && !saved.subs && !onInstagram()) saved.subs = JSON.parse(old);
  } catch {}
  for (const k of Object.keys(RANGES)) [$(k + "Min").value, $(k + "Max").value] = saved[k] || ["", ""];
}
const activeRanges = () => rangeKeys().filter(k => rangeOf(k).some(v => v != null)).length;
