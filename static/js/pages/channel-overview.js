// Channel → Overview (/channel): the full picture over time. Daily views and subscribers,
// CTR × retention for every video, and the complete upload list.

function channelOverviewHTML(d) {
  return `${meHead()}
  <div class="box-h sec"><h2>Last ${myChannel.pulse?.days || 28} days</h2>${rb("pulse")}${info(`Compared with the ${myChannel.pulse?.days || 28} days before.`)}</div>
  ${renderPulse()}
  <div class="box"><div class="box-h"><h2>Daily views</h2>${rb("trend")}${info(`Last ${myChannel.trend?.length || 90} days. ● marks an upload day.`)}</div>
    <div class="chart" id="trendChart"></div>
    <div class="subhead">Net subscribers per day</div><div class="chart" id="subsChart"></div></div>
  <div class="box"><div class="box-h"><h2>CTR × retention</h2>${d.ok.length >= 4 ? info(`${d.ok.length} videos with ${MIN_IMPRESSIONS}+ impressions. The lines are your median CTR (${d.ctrBar.toFixed(1)}%, ${ctrSince()}) and the retention of your videos of similar length. Click a dot to open the video.`) : ""}</div>
      ${d.ok.length >= 4 ? `<div class="chart" id="quadChart"></div>${quadrantKey(d)}`
        : `<p class="hint">Needs CTR for at least 4 videos. Press ↻ CTR.</p>`}</div>
  <div class="box"><div class="box-h"><h2>Latest uploads</h2>${rb("videos")}${rb("ctr", "CTR")}<span class="spacer"></span>
    <a class="link" href="/channel#videos">All videos →</a></div>${videoTable([...myChannel.videos].sort(byNewest).slice(0, 10))}</div>`;
}

// How many videos sit in each quadrant, and what to do about each
function quadrantKey(d) {
  return `<div class="qkey">${Object.entries(DIAG).map(([k, x]) => {
    const n = d.ok.filter(v => v.diag === k).length;
    return `<div><span class="pill diag-${k}">${x.label}</span> <b>${n}</b> ${info(x.tip)}</div>`;
  }).join("")}</div>`;
}

PAGES.overview = channelOverviewHTML;
