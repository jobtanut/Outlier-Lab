// Shared state, number/date formatting and the api() helper. Loaded first; everything else uses it.

const STATUSES = ["New", "Promoted", "Parked", "Killed"];
let appState = { channels: [], signals: [], keywords: [], suggested: [], scout: {} };
let tab = "New", sel = 0, poll = null;
let view = "dash";            // the view on screen: the page, or a tab/sub-page of it (see route() in shell.js)
// Each page's views register their HTML builder here, e.g. PAGES.dash = dashHTML (drawn by renderMeView)
const PAGES = {};
let openVideoId = null;      // on /channel#video/<id>
let openCompetitorId = null; // on /competitors#<id>

const $ = id => document.getElementById(id);
const fmt = n => n == null ? "–" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "K" : String(Math.round(n));
const ago = iso => { const d = Math.floor((Date.now() - new Date(iso)) / 864e5); return d === 0 ? "today" : d + "d ago"; };
const dur = s => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
// Average views per hour from publish to the scan that counted the views
const vph = s => s.views / Math.max((new Date(s.updated) - new Date(s.published_at || s.published)) / 36e5, 1);
const fmtRate = n => n >= 1e3 ? fmt(n) : n >= 10 ? String(Math.round(n)) : n.toFixed(1);
// Saved videos (Promoted, Parked…) keep aging; past a year they're flagged
const OUTDATED_DAYS = 365;
const ageDays = s => Math.floor((Date.now() - new Date(s.published_at || s.published)) / 864e5);
// Score badge color: 100×+ blue, 50×+ purple, 10×+ red, below that dark
const tier = x => x >= 100 ? "t100" : x >= 50 ? "t50" : x >= 10 ? "t10" : "";
// Public view counts changed on 24 Aug 2026 (autoplay now counts). A video published after that is
// compared with a 180-day baseline that mixes both ways of counting, so its score runs high by an
// unknown amount. Clears itself once baselines are all new-style (~20 Feb 2027).
const MIXED_BASELINE_UNTIL = "2027-02-20";
const mixedBaseline = s => new Date() < new Date(MIXED_BASELINE_UNTIL) && (s.published_at || s.published) >= "2026-08-24";
// Subscriber label: 300K+ gold, 100K+ blue, smaller channels plain
const subsPill = n => n >= 3e5 ? `<span class="pill subs-gold">${fmt(n)} subs</span>`
  : n >= 1e5 ? `<span class="pill subs-blue">${fmt(n)} subs</span>` : `<span>${fmt(n)} subs</span>`;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// For endpoints that answer with the app state (/api/state and the actions): saves it as appState and redraws.
async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || "Request failed");
  appState = data; render(); return data;
}

// For endpoints that answer with other data (competitors, first weeks): returns it and touches nothing else.
async function getJSON(path, opts = {}) {
  const r = await fetch(path, { ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined }), data = await r.json();
  if (!r.ok) throw new Error(data.error || "Request failed");
  return data;
}
