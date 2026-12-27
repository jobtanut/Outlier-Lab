// Pieces used on more than one channel page: the video table and the channel header strip.

function videoTable(vids, cur, compact = false) {
  return `<div class="vtable ${compact ? "compact" : ""}"><div class="vrow head"><span></span><span>Video</span><span class="num" title="Thumbnail CTR ${ctrSince()}: the reach report doesn't go further back">CTR</span><span class="num" title="Lifetime; ↓ = below your videos of similar length">Retention</span>
      <span class="num opt" title="Engaged views: people who stayed past the first seconds">Eng. views</span><span class="num opt">Score</span><span class="num opt">Subs / 1K</span><span class="opt">Diagnosis</span></div>
    ${vids.map(x => `<a class="vrow clickable ${x.id === cur ? "open" : ""}" href="${vlink(x.id)}">
      <img loading="lazy" src="https://i.ytimg.com/vi/${x.id}/mqdefault.jpg" alt="">
      <span><span class="vt">${esc(x.title)}</span><span class="vsub">${x.published} · ${dur(x.seconds)}${x.topic ? " · " + x.topic : ""}</span></span>
      <span class="num big ${lowCtr(x) ? "low" : ""}" title="${x.impressions ? fmt(x.impressions) + " impressions " + ctrSince() + (ctrOk(x) != null ? ` · ${ctrLevel(x.ctr)[0]} (${CTR_BENCHMARK})` : "") : "No impressions in the report window"}${lowCtr(x) ? ` · below your ${myChannel.ctrBar.toFixed(1)}% median` : ""}">${x.ctr != null ? (lowCtr(x) ? "↓ " : "") + x.ctr.toFixed(1) + "%" : "–"}</span>
      <span class="num big ${lowRet(x) ? "low" : ""}" title="${x.retBar ? `Your videos of similar length: ${Math.round(x.retBar)}%` : ""}">${x.avd_pct != null ? (lowRet(x) ? "↓ " : "") + Math.round(x.avd_pct) + "%" : "–"}<small> · ${mmss(x.avd)}</small></span>
      <span class="num opt" title="${fmt(x.views)} plain views">${fmt(ev(x))}</span>
      <span class="num opt"><span class="badge ${tier(x.score) || (x.score >= 2 ? "lift" : "")}"
        title="${fmt(ev(x))} engaged views ÷ ${fmt(x.baseline)}, the median of your videos before it">${x.baseline ? x.score.toFixed(2) + "×" : "–"}</span></span>
      <span class="num opt">${subsPer1k(x) != null ? subsPer1k(x).toFixed(1) : "–"}</span>
      <span class="opt">${x.diag ? `<span class="pill diag-${x.diag}" title="${DIAG[x.diag].tip}">${DIAG[x.diag].label}</span>` : ""}</span>
    </a>`).join("")}</div>`;
}

function meHead() {
  // Banner follows the live connection check (youtube), so it goes away as soon as you're reconnected
  const err = appState.scout?.error || "", login = youtube ? !youtube.connected : /login|reconnect|sign.?in|token/i.test(err);
  const stale = myChannel.updated && (Date.now() - new Date(myChannel.updated)) / 864e5 > 2;
  const banner = login ? `<div class="alert"><b>YouTube sign-in expired.</b> Everything below is from ${new Date(myChannel.updated).toLocaleDateString([], { dateStyle: "medium" })}.
      <a class="pill-btn" href="/oauth/start">Reconnect YouTube</a></div>`
    : stale ? `<div class="alert">These numbers are from ${new Date(myChannel.updated).toLocaleDateString([], { dateStyle: "medium" })}. Press Refresh all for today's.</div>` : "";
  return `${banner}<div class="me-head">
    <h2>${esc(myChannel.title)}</h2>${subsPill(myChannel.subscribers)}
    <span class="spacer"></span>
    <span>Updated ${new Date(myChannel.updated).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
    ${rb("all", "Refresh all")}
  </div>`;
}

// The 28-day chain: reach → click → hold → convert, last 28 days against the 28 before.
// Net subs = impressions × CTR × (watch) × conversion, so the link that fell furthest is where to look first.
function chainHTML() {
  const p = myChannel.pulse; if (!p) return unavailable("pulse");
  const c = p.current || {}, q = p.previous || {}, w = ctrWindows(p.days);
  const views = r => r.engagedViews ?? r.views, net = r => (r.subscribersGained || 0) - (r.subscribersLost || 0);
  const per1k = (r, ctr) => ctr != null && r.averageViewDuration ? ctr * r.averageViewDuration / 60 * 10 : null;
  const reach = `Covers ${w.days || 0} days of reach reports in each period.`;
  const rows = [
    { k: "impr", tip: `How often YouTube showed your thumbnails. ${reach}`, name: "Impressions", now: w.impr, before: w.imprPrev, show: fmt, link: true },
    { k: "ctr", tip: `The share of impressions that got a click: ${CTR_BENCHMARK}. ${reach}`, name: "Thumbnail CTR", now: w.cur, before: w.prev, show: v => v.toFixed(2) + "%", link: true },
    { k: "avd", tip: "How long the average view lasts.", name: "Average view duration", now: c.averageViewDuration, before: q.averageViewDuration, show: mmss, link: true },
    { k: "wpm", tip: "Minutes watched for every 1,000 impressions: CTR × average view duration × 10.", name: "Watch min per 1K impressions", now: per1k(c, w.cur), before: per1k(q, w.prev), show: v => Math.round(v) },
    { k: "views", tip: "People who stayed past the first seconds.", name: "Engaged views", now: views(c), before: views(q), show: fmt },
    { k: "conv", tip: "New subscribers minus lost ones, for every 1,000 engaged views.", name: "Net subs per 1K engaged views", now: views(c) ? net(c) / views(c) * 1000 : null, before: views(q) ? net(q) / views(q) * 1000 : null, show: v => v.toFixed(1), link: true },
    { k: "net", tip: "Subscribers gained minus subscribers lost.", name: "Net subscribers", now: net(c), before: net(q), show: v => (v >= 0 ? "+" : "") + fmt(v) },
  ].map(r => ({ ...r, change: r.now != null && r.before ? (r.now - r.before) / Math.abs(r.before) * 100 : null }));
  const worst = rows.filter(r => r.link && r.change != null).sort((a, b) => a.change - b.change)[0];
  return `<div class="chain"><div class="chrow head"><span></span><span class="num">${p.days} days before</span><span class="num">Last ${p.days} days</span><span class="num">Change</span><span></span></div>
    ${rows.map(r => `<div class="chrow ${r.link ? "chain-link" : "result"} ${worst === r && r.change < -5 ? "worst" : ""}"><span>${r.name} ${info(r.tip)}</span>
      <span class="num">${r.before != null ? r.show(r.before) : "–"}</span><span class="num"><b>${r.now != null ? r.show(r.now) : "–"}</b></span>
      <span class="num ${r.change == null ? "" : r.change >= 1 ? "up" : r.change <= -1 ? "down" : ""}">${r.change == null ? "–" : (r.change > 0 ? "▲ " : r.change < 0 ? "▼ " : "") + Math.abs(r.change).toFixed(0) + "%"}</span>
      <span class="why">${worst === r && r.change < -5 ? "← fell furthest: look here first" : ""}</span></div>`).join("")}</div>`;
}
const chainNote = () => `Last ${myChannel.pulse?.days || 28} days vs the ${myChannel.pulse?.days || 28} before.`;
