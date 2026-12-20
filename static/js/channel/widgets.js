// Pieces used on more than one channel page: the video table and the channel header strip.

function videoTable(vids, cur, compact = false) {
  return `<div class="vtable ${compact ? "compact" : ""}"><div class="vrow head"><span></span><span>Video</span><span class="num">CTR</span><span class="num">Retention</span>
      <span class="num opt">Views</span><span class="num opt">Score</span><span class="num opt">Subs / 1K</span><span class="opt">Diagnosis</span></div>
    ${vids.map(x => `<a class="vrow clickable ${x.id === cur ? "open" : ""}" href="${vlink(x.id)}">
      <img loading="lazy" src="https://i.ytimg.com/vi/${x.id}/mqdefault.jpg" alt="">
      <span><span class="vt">${esc(x.title)}</span><span class="vsub">${x.published} · ${dur(x.seconds)}${x.topic ? " · " + x.topic : ""}</span></span>
      <span class="num big ${x.ctr != null && x.ctr < CTR_GOOD ? "low" : ""}" title="${x.impressions ? fmt(x.impressions) + " impressions" : "No impressions in the report window"}${x.ctr != null && x.ctr < CTR_GOOD ? ` · below ${CTR_GOOD}%` : ""}">${x.ctr != null ? (x.ctr < CTR_GOOD ? "↓ " : "") + x.ctr.toFixed(1) + "%" : "–"}</span>
      <span class="num big ${x.avd_pct != null && x.avd_pct < RET_GOOD ? "low" : ""}" title="${x.avd_pct != null && x.avd_pct < RET_GOOD ? `Below ${RET_GOOD}%` : ""}">${x.avd_pct != null ? (x.avd_pct < RET_GOOD ? "↓ " : "") + Math.round(x.avd_pct) + "%" : "–"}<small> · ${mmss(x.avd)}</small></span>
      <span class="num opt">${fmt(x.views)}</span>
      <span class="num opt"><span class="badge ${tier(x.score) || (x.score >= 2 ? "lift" : "")}"
        title="${fmt(x.views)} views ÷ ${fmt(x.baseline)} your avg (same period)">${x.baseline ? x.score.toFixed(2) + "×" : "–"}</span></span>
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
