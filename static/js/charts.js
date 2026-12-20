// Hand-built SVG charts with hover tooltips. drawCharts() draws whichever chart boxes the open page has.

// ---------- charts ----------
const tipEl = () => $("chartTip");
function showTip(html, cx, cy) {
  const t = tipEl(); t.innerHTML = html; t.hidden = false;
  t.style.left = Math.max(8, Math.min(innerWidth - t.offsetWidth - 8, cx + 14)) + "px";
  t.style.top = Math.max(8, cy - t.offsetHeight - 12) + "px";
}
function hideTip() { tipEl().hidden = true; }
const yTicks = (max, y, x0, x1, fmtv = fmt, min = 0) => [min, (min + max) / 2, max].map(t =>
  `<line class="grid" x1="${x0}" x2="${x1}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${x0 - 6}" y="${y(t) + 4}" text-anchor="end">${fmtv(t)}</text>`).join("");

function drawCharts(d) {
  // A chart drawn while its box is hidden would get zero/negative widths; wait until it's laid out
  const box = document.querySelector("#meView .chart");
  if (box && box.clientWidth < 80) { requestAnimationFrame(() => view !== "ideas" && drawCharts(d)); return; }
  if ($("trendChart")) drawTrend();
  if ($("quadChart")) drawQuadrant(d);
  if ($("retChart")) drawRetention();
  if ($("launchChart")) drawLaunch();
  if ($("recentChart")) drawRecent();
  if ($("fwChart")) drawFirstWeek();
  if (document.querySelector("[data-trend]")) drawTrends();
  if ($("compChart")) drawCompetitorChart();
}

// Generic bar chart, one bar per item in order: o = {items: [{value, cls, tip, href}], line: [values] (optional),
// lineName, yFmt, xFmt(i), H, clip}. Bars with cls "hi" are highlighted, "lo" dimmed; click follows href.
// clip (0–1): fit the axis to that share of the bars, so one huge hit doesn't flatten the rest. Taller bars are
// cut at the top and labelled with their real value.
function barChart(el, o) {
  const W = el.clientWidth, H = o.H || 200, L = 48, R = 12, T = o.clip ? 36 : 10, B = 24, n = o.items.length, yf = o.yFmt || fmt;
  if (!n) { el.innerHTML = `<p class="hint">Nothing to show yet.</p>`; return; }
  const vals = o.items.map(b => b.value || 0), lineVals = (o.line || []).filter(v => v != null);
  const fitTo = o.clip ? [...vals].sort((a, b) => a - b)[Math.floor((n - 1) * o.clip)] * 1.15 : Math.max(...vals);
  const max = niceMax(Math.max(1, fitTo, ...lineVals));
  const step = (W - L - R) / n, bw = Math.max(2, Math.min(28, step * 0.7));
  const x = i => L + step * (i + 0.5), y = v => T + (H - T - B) * (1 - v / max);
  const line = (o.line || []).map((v, i) => v == null ? "" : `${i && o.line[i - 1] != null ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${esc(o.label || "bar chart")}">${yTicks(max, y, L, W - R, yf)}
    ${o.items.map((b, i) => `<rect class="mark-col ${b.cls || ""}" data-i="${i}" x="${(x(i) - bw / 2).toFixed(1)}" y="${y(Math.min(max, b.value || 0)).toFixed(1)}"
      width="${bw.toFixed(1)}" height="${Math.max(0, y(0) - y(Math.min(max, b.value || 0))).toFixed(1)}" rx="2" style="cursor:${b.href ? "pointer" : "default"}"/>`).join("")}
    ${(() => {  // labels for cut bars; a label too close to the previous one drops a line so they don't overlap
      let lastX = -1e9, row = 0;
      return o.items.map((b, i) => {
        if (!(b.value > max)) return "";
        row = x(i) - lastX < 44 ? (row + 1) % 2 : 0; lastX = x(i);
        return `<text class="annot clip-label" x="${x(i)}" y="${12 + row * 12}" text-anchor="middle">↑${yf(b.value)}</text>`;
      }).join("");
    })()}
    ${line ? `<path class="median-line" d="${line}"/>` : ""}
    ${o.xFmt ? [0, n - 1].map((i, k) => `<text class="axis" x="${x(i)}" y="${H - 6}" text-anchor="${k ? "end" : "start"}">${o.xFmt(i)}</text>`).join("") : ""}</svg>`;
  el.querySelectorAll("rect[data-i]").forEach(r => {
    const b = o.items[+r.dataset.i], i = +r.dataset.i;
    r.onmousemove = e => showTip(`${b.tip || ""}<br>${o.lineName && o.line?.[i] != null ? `${esc(o.lineName)}: <b>${yf(o.line[i])}</b>` : ""}`, e.clientX, e.clientY);
    r.onmouseleave = hideTip;
    if (b.href) r.onclick = () => { hideTip(); b.href.startsWith("#") ? location.hash = b.href.slice(1) : open(b.href, "_blank"); };
  });
}

// Generic line chart: o = {n, series: [{cls, name, values}], xFmt, yFmt, H, fit}. "main" also gets a soft area.
// fit: the axis spans the data's own range instead of starting at 0, ignoring the top and bottom 5% of thin "peer" points.
function lineChart(el, o) {
  const W = el.clientWidth, H = o.H || 220, L = 48, R = 12, T = 10, B = 24, n = o.n, yf = o.yFmt || fmt;
  if (!(n >= 2)) { el.innerHTML = `<p class="hint">Not enough days yet.</p>`; return; }
  let min = 0, max = niceMax(Math.max(1, ...o.series.flatMap(s => (s.values || []).filter(v => v != null))));
  if (o.fit) {
    const pts = o.series.flatMap(s => { const v = (s.values || []).filter(a => a != null).sort((a, b) => a - b);
      return s.cls === "peer" ? v.slice(Math.floor(v.length * .05), Math.ceil(v.length * .95)) : v; });
    const lo = Math.min(...pts), hi = Math.max(...pts), pad = (hi - lo) * 0.12 || hi * 0.1 || 1;
    min = Math.max(0, lo - pad); max = hi + pad;
  }
  const x = i => L + (W - L - R) * i / (n - 1), y = v => T + (H - T - B) * (1 - (Math.min(max, Math.max(min, v)) - min) / (max - min));
  const path = vals => { let d = "", pen = false; (vals || []).forEach((v, i) => {
    if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; }); return d; };
  const main = o.series.find(s => s.cls === "main");
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${esc(o.label || "chart")}">${yTicks(max, y, L, W - R, yf, min)}
    ${(() => {  // soft area under the main line, from its first to its last real point
      const v = main?.values || [], i0 = v.findIndex(a => a != null), i1 = v.length - 1 - [...v].reverse().findIndex(a => a != null);
      return i0 < 0 ? "" : `<path class="mark-area" d="${v.slice(i0, i1 + 1).map((a, k) => `${k ? "L" : "M"}${x(i0 + k).toFixed(1)},${y(a ?? 0).toFixed(1)}`).join("")}L${x(i1)},${y(min)}L${x(i0)},${y(min)}Z"/>`;
    })()}
    ${o.series.map(s => `<path class="ln ${s.cls}" d="${path(s.values)}"/>`).join("")}
    ${[0, Math.floor((n - 1) / 2), n - 1].map((i, k) => `<text class="axis" x="${x(i)}" y="${H - 6}" text-anchor="${["start", "middle", "end"][k]}">${o.xFmt(i)}</text>`).join("")}
    <line class="crosshair" y1="${T}" y2="${H - B}" visibility="hidden"/>
    <rect class="hit" x="${L}" y="0" width="${W - L - R}" height="${H}"/></svg>`;
  const svg = el.querySelector("svg"), cross = svg.querySelector(".crosshair"), hit = svg.querySelector(".hit");
  hit.onmousemove = e => {
    const i = Math.max(0, Math.min(n - 1, Math.round((e.offsetX - L) / (W - L - R) * (n - 1))));
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
    const lines = o.series.filter(s => s.cls !== "peer" && s.values?.[i] != null).reverse().map(s => `${esc(s.name)}: <b>${yf(s.values[i])}</b>`);
    showTip(`<b>${o.xFmt(i)}</b><br>${lines.join("<br>") || "–"}`, e.clientX, e.clientY);
  };
  hit.onmouseleave = () => { hideTip(); cross.setAttribute("visibility", "hidden"); };
}

function deepState(el) {
  if (!deepDive || deepDive.id !== openVideoId || deepDive.loading) { el.innerHTML = `<p class="hint">Loading… (the first visit to a video fetches the 10 around it too)</p>`; return false; }
  if (deepDive.error) { el.innerHTML = `<p class="hint">Not available: ${esc(deepDive.error.slice(0, 140))}</p>`; return false; }
  return true;
}

function drawLaunch() {
  const el = $("launchChart"), x = myChannel.videos.find(v => v.id === openVideoId);
  if (!x || !deepState(el)) return;
  // Window = this video's own age (max 90 days); peers are cut to it. The median uses only the peers old
  // enough to cover the whole window, so it doesn't jump when a younger one runs out of days.
  const { nb } = compSet(x), me = cumulative(x) || [], N = me.length;
  const peers = nb.map(v => cumulative(v)).filter(c => c && c.length).map(c => c.slice(0, N));
  const full = peers.filter(c => c.length >= N), base = full.length >= 3 ? full : peers;
  const med = Array.from({ length: N }, (_, i) => { const a = base.map(c => c[i]).filter(v => v != null); return a.length >= 3 ? median(a) : null; });
  lineChart(el, { n: N, H: 240, label: "Cumulative views since publishing", xFmt: i => `Day ${i + 1}`,
    series: [...peers.map(c => ({ cls: "peer", values: c, name: "" })), { cls: "median-line", values: med, name: "Median around it" },
      { cls: "main", values: me, name: "This video" }] });
}

function drawRecent() {
  const el = $("recentChart");
  if (!deepState(el)) return;
  const end = new Date(); end.setDate(end.getDate() - 1);
  const days = Array.from({ length: 90 }, (_, i) => { const d = new Date(end); d.setDate(end.getDate() - 89 + i); return d.toISOString().slice(0, 10); });
  const by = Object.fromEntries(deepDive.recent.map(([d, v]) => [d, v]));
  const x = myChannel.videos.find(v => v.id === openVideoId), start = x ? x.published.slice(0, 10) : "";
  lineChart(el, { n: 90, H: 240, label: "Daily views, last 90 days", xFmt: i => shortDate(days[i]),
    series: [{ cls: "main", name: "Views", values: days.map(d => d < start ? null : by[d] || 0) }] });
}

function drawTrend() {
  const el = $("trendChart"), rows = myChannel.trend || [];
  if (!rows.length) { el.innerHTML = unavailable("trend"); $("subsChart").innerHTML = ""; return; }
  const W = el.clientWidth, H = 190, L = 44, R = 12, T = 10, B = 24, n = rows.length;
  const max = niceMax(Math.max(...rows.map(r => r.views)));
  const x = i => L + (W - L - R) * i / Math.max(1, n - 1), y = v => T + (H - T - B) * (1 - v / max);
  const line = rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r.views).toFixed(1)}`).join("");
  const uploads = {};
  for (const v of myChannel.videos || []) (uploads[v.published] ||= []).push(v.title);
  const dots = rows.map((r, i) => uploads[r.day] ? `<circle class="mark-dot" cx="${x(i)}" cy="${y(r.views)}" r="4.5"/>` : "").join("");
  const xl = [0, Math.floor(n / 2), n - 1].map((i, k) =>
    `<text class="axis" x="${x(i)}" y="${H - 6}" text-anchor="${["start", "middle", "end"][k]}">${shortDate(rows[i].day)}</text>`).join("");
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Daily views, last ${n} days">
    ${yTicks(max, y, L, W - R)}
    <path class="mark-area" d="${line}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z"/><path class="mark-line" d="${line}"/>${dots}${xl}
    <line class="crosshair" id="trendX" y1="${T}" y2="${H - B}" visibility="hidden"/>
    <circle class="focus-dot" id="trendDot" r="5" visibility="hidden"/>
    <rect class="hit" x="${L}" y="0" width="${W - L - R}" height="${H}"/></svg>`;
  const svg = el.querySelector("svg"), hit = svg.querySelector(".hit");
  hit.onmousemove = e => {
    const i = Math.max(0, Math.min(n - 1, Math.round((e.offsetX - L) / (W - L - R) * (n - 1)))), r = rows[i];
    svg.querySelector("#trendX").setAttribute("x1", x(i)); svg.querySelector("#trendX").setAttribute("x2", x(i));
    svg.querySelector("#trendX").setAttribute("visibility", "visible");
    Object.entries({ cx: x(i), cy: y(r.views), visibility: "visible" }).forEach(([k, v]) => svg.querySelector("#trendDot").setAttribute(k, v));
    showTip(`<b>${shortDate(r.day)}</b><br>${fmt(r.views)} views<br>+${r.subscribersGained} / −${r.subscribersLost} subscribers`
      + (uploads[r.day] ? `<br>● ${uploads[r.day].map(esc).join("<br>● ")}` : ""), e.clientX, e.clientY);
  };
  hit.onmouseleave = () => { hideTip(); svg.querySelector("#trendX").setAttribute("visibility", "hidden"); svg.querySelector("#trendDot").setAttribute("visibility", "hidden"); };

  // Net subscribers per day: its own chart (different scale), columns from a zero baseline
  const sEl = $("subsChart"), SH = 90, net = rows.map(r => r.subscribersGained - r.subscribersLost);
  const top = niceMax(Math.max(1, ...net)), bot = Math.min(0, ...net);
  const sy = v => T + (SH - T - 18) * (top - v) / (top - bot), slot = (W - L - R) / n, bw = Math.max(2, Math.min(24, slot - 2));
  const cols = net.map((v, i) => {
    const h = Math.abs(sy(v) - sy(0)), cx = L + slot * i + (slot - bw) / 2;
    return `<path class="mark-col${v < 0 ? " neg" : ""}" data-i="${i}" d="M${cx},${sy(0)}V${v >= 0 ? sy(0) - Math.max(0, h - 2) : sy(0) + Math.max(0, h - 2)}`
      + `q0,${v >= 0 ? -2 : 2} 2,${v >= 0 ? -2 : 2}h${bw - 4}q2,0 2,${v >= 0 ? 2 : -2}V${sy(0)}Z"/>`;
  }).join("");
  sEl.innerHTML = `<svg width="${W}" height="${SH}" role="img" aria-label="Net subscribers per day">
    <line class="grid" x1="${L}" x2="${W - R}" y1="${sy(0)}" y2="${sy(0)}"/>
    <text class="axis" x="${L - 6}" y="${sy(top) + 4}" text-anchor="end">${fmt(top)}</text>
    <text class="axis" x="${L - 6}" y="${sy(0) + 4}" text-anchor="end">0</text>${cols}
    <rect class="hit" x="${L}" y="0" width="${W - L - R}" height="${SH}"/></svg>`;
  const sh = sEl.querySelector(".hit");
  sh.onmousemove = e => {
    const i = Math.max(0, Math.min(n - 1, Math.floor((e.offsetX - L) / slot))), r = rows[i];
    sEl.querySelectorAll(".mark-col").forEach(c => c.classList.toggle("dim", +c.dataset.i !== i));
    showTip(`<b>${shortDate(r.day)}</b><br>Net ${net[i] >= 0 ? "+" : ""}${net[i]} (+${r.subscribersGained} / −${r.subscribersLost})`, e.clientX, e.clientY);
  };
  sh.onmouseleave = () => { hideTip(); sEl.querySelectorAll(".mark-col").forEach(c => c.classList.remove("dim")); };
}

function drawQuadrant(d) {
  const el = $("quadChart"), W = el.clientWidth, H = 300, L = 44, R = 14, T = 12, B = 30;
  // x = retention against videos of similar length (1.0 = same), y = CTR; lines at 1.0 and your median CTR
  const xMax = Math.max(2, Math.ceil(Math.max(...d.ok.map(v => v.retRel)) * 4) / 4), yMax = niceMax(Math.max(...d.ok.map(v => v.ctr)) * 1.05);
  const x = v => L + (W - L - R) * v / xMax, y = v => T + (H - T - B) * (1 - v / yMax);
  const corner = (cx, cy, anchor, text) => `<text class="qlabel" x="${cx}" y="${cy}" text-anchor="${anchor}">${text}</text>`;
  const dots = d.ok.map((v, i) => `<circle class="qdot${v.diag === "inline" ? " inline" : ""}" data-i="${i}" cx="${x(v.retRel)}" cy="${y(v.ctr)}" r="5"/>`).join("");
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="CTR against retention for each video">
    ${yTicks(yMax, y, L, W - R, n => n.toFixed(n < 10 && n % 1 ? 1 : 0) + "%")}
    ${[0, 1, xMax].map(t => `<text class="axis" x="${x(t)}" y="${H - 14}" text-anchor="middle">${t}×</text>`).join("")}
    <text class="axis" x="${W - R}" y="${H - 2}" text-anchor="end">retention vs your videos of similar length →</text>
    <text class="axis" x="${L}" y="${T - 2}">CTR ↑</text>
    <rect class="noise-band" x="${x(1 - NOISE)}" y="${T}" width="${x(1) - x(1 - NOISE)}" height="${H - T - B}"/>
    <rect class="noise-band" x="${L}" y="${y(d.ctrBar)}" width="${W - L - R}" height="${y(d.ctrBar * (1 - NOISE)) - y(d.ctrBar)}"/>
    <line class="median" x1="${x(1)}" x2="${x(1)}" y1="${T}" y2="${H - B}"/>
    <line class="median" x1="${L}" x2="${W - R}" y1="${y(d.ctrBar)}" y2="${y(d.ctrBar)}"/>
    ${corner(W - R - 4, T + 14, "end", "Winners")}${corner(W - R - 4, H - B - 6, "end", "Re-package")}
    ${corner(L + 6, T + 14, "start", "Fix the hook")}${corner(L + 6, H - B - 6, "start", "Low priority")}
    ${dots}</svg>`;
  el.querySelectorAll(".qdot").forEach(c => {
    const v = d.ok[+c.dataset.i];
    c.onmousemove = e => showTip(`<b>${esc(v.title)}</b><br>CTR ${v.ctr.toFixed(1)}% (median ${d.ctrBar.toFixed(1)}%) · retention ${Math.round(v.avd_pct)}% (similar length: ${Math.round(v.retBar)}%)<br>`
      + `${fmt(ev(v))} engaged views · ${fmt(v.impressions)} impressions<br><i>${DIAG[v.diag].label}</i>: ${DIAG[v.diag].tip}<br><small>Click to open this video</small>`, e.clientX, e.clientY);
    c.onmouseleave = hideTip;
    c.onclick = () => { hideTip(); location.hash = "video/" + v.id; };
  });
}


function drawRetention() {
  const el = $("retChart"), note = $("retNote"), vid = (myChannel.videos || []).find(v => v.id === retention?.id);
  if (retention?.id !== openVideoId || retention.loading) { el.innerHTML = `<p class="hint">Loading retention… (first time per video can take a few seconds)</p>`; note.textContent = ""; return; }
  if (retention.error || !retention.points?.length) { el.innerHTML = `<p class="hint">No retention data for this video${retention.error ? ": " + esc(retention.error.slice(0, 100)) : ""}.</p>`; note.textContent = ""; return; }
  const pts = retention.points, W = el.clientWidth, H = 240, L = 44, R = 12, T = 10, B = 24, secs = vid?.seconds || 0;
  const yMax = niceMax(Math.max(1, ...pts.map(p => p.watching)) * 100);
  const x = t => L + (W - L - R) * t, y = v => T + (H - T - B) * (1 - v * 100 / yMax);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.watching).toFixed(1)}`).join("");
  const at = t => mmss(t * secs);
  const drop = findDrop(pts);
  el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Retention curve">
    ${yTicks(yMax, v => y(v / 100), L, W - R, n => Math.round(n) + "%")}
    ${[0, 0.5, 1].map((t, k) => `<text class="axis" x="${x(t)}" y="${H - 6}" text-anchor="${["start", "middle", "end"][k]}">${secs ? at(t) : t * 100 + "%"}</text>`).join("")}
    <path class="mark-area" d="${line}L${x(pts[pts.length - 1].t)},${y(0)}L${x(pts[0].t)},${y(0)}Z"/><path class="mark-line" d="${line}"/>
    ${drop ? `<circle class="mark-dot" cx="${x(drop.t)}" cy="${y(drop.watching)}" r="5"/>
      <text class="annot" x="${Math.min(x(drop.t) + 8, W - R - 110)}" y="${y(drop.watching) - 10}">biggest drop · ${at(drop.t)}</text>` : ""}
    <line class="crosshair" id="retX" y1="${T}" y2="${H - B}" visibility="hidden"/>
    <rect class="hit" x="${L}" y="0" width="${W - L - R}" height="${H}"/></svg>`;
  const svg = el.querySelector("svg"), hit = svg.querySelector(".hit");
  hit.onmousemove = e => {
    const t = Math.max(0, Math.min(1, (e.offsetX - L) / (W - L - R)));
    const p = pts.reduce((a, b) => Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a);
    const xl = svg.querySelector("#retX"); xl.setAttribute("x1", x(p.t)); xl.setAttribute("x2", x(p.t)); xl.setAttribute("visibility", "visible");
    showTip(`<b>${secs ? at(p.t) : Math.round(p.t * 100) + "%"}</b><br>${Math.round(p.watching * 100)}% still watching<br>`
      + `${p.relative >= 0.55 ? "Above" : p.relative <= 0.45 ? "Below" : "About"} typical for similar-length videos`, e.clientX, e.clientY);
  };
  hit.onmouseleave = () => { hideTip(); svg.querySelector("#retX").setAttribute("visibility", "hidden"); };
  const rel = pts.reduce((a, p) => a + p.relative, 0) / pts.length;
  const end = pts[pts.length - 1].watching;
  note.textContent = `${vid ? vid.title.slice(0, 50) + " · " : ""}${Math.round(end * 100)}% reach the end · `
    + `${rel >= 0.55 ? "above" : rel <= 0.45 ? "below" : "about"} typical retention for similar-length videos`
    + (drop ? ` · biggest drop at ${at(drop.t)}` : "");
}
