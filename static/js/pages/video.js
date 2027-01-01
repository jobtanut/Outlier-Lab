// One video (/channel#video/<id>): compares one video with its neighbours and topic, gives a verdict, loads its data.

// ---------- video page ----------
// Comparison set: the 5 long-form videos published before and the 5 after (channel momentum at the time),
// plus up to 5 recent videos on the same topic.
function compSet(x) {
  const all = [...myChannel.videos].sort((a, b) => -byNewest(a, b)), i = all.findIndex(v => v.id === x.id);
  const nb = [...all.slice(Math.max(0, i - 5), i), ...all.slice(i + 1, i + 6)];
  const topic = x.topic ? all.filter(v => v.topic === x.topic && v.id !== x.id && !nb.includes(v)).sort(byNewest).slice(0, 5) : [];
  return { nb, topic };
}
// Cumulative views per day since publishing (index 0 = launch day), from the launch curve
function cumulative(v) {
  const rows = deepDive?.launch?.[v.id]; if (!rows) return null;
  const p0 = new Date(v.published.slice(0, 10) + "T00:00:00"), n = Math.min(90, ageDays(v));
  const arr = new Array(Math.max(0, n)).fill(0);
  // rows: [day, views, subs, engaged views]; engaged where the row has it
  for (const r of rows) { const i = Math.round((new Date(r[0] + "T00:00:00") - p0) / 864e5); if (i >= 0 && i < n) arr[i] += r[3] ?? r[1]; }
  let s = 0; return arr.map(a => s += a);
}
const dayN = (v, n) => { if (ageDays(v) < n) return null; const c = cumulative(v); return c && c.length >= n ? c[n - 1] : null; };
const METRICS = [
  // The chain: reach → click → hold → convert. All views are engaged views.
  { k: "impr", tip: "How often YouTube showed this thumbnail.", label: "Impressions", f: x => x.impressions, show: fmt },
  { k: "ctr", tip: "The share of impressions that got a click.", label: "Thumbnail CTR", f: ctrOk, show: n => n.toFixed(1) + "%", level: ctrLevel },
  { k: "hold", tip: "The share of viewers still watching 30 seconds in.", label: "Still watching at 30 s", f: hold30, show: n => Math.round(n) + "%" },
  { k: "ret", tip: "The average share of the video people watched.", label: "Retention", f: x => x.avd_pct, show: n => Math.round(n) + "%" },
  { k: "wpm", tip: "Minutes watched for every 1,000 impressions: CTR × average view duration × 10.", label: "Watch min per 1K impressions", f: watchPer1k, show: n => Math.round(n) },
  { k: "conv", tip: "New subscribers minus lost ones, for every 1,000 engaged views.", label: "Subs per 1K engaged views", f: subsPer1k, show: n => n.toFixed(1) },
  { k: "d7", tip: "People who stayed past the first seconds, in the first week.", label: "Engaged views, first 7 days", f: x => dayN(x, 7), show: fmt },
  { k: "score", tip: "Engaged views ÷ the median of your videos before it.", label: "Outlier score", f: x => x.baseline ? x.score : null, show: n => n.toFixed(2) + "×" },
];
const MET = Object.fromEntries(METRICS.map(m => [m.k, m]));

function compareTile(m, x, nb, topic) {
  const v = m.f(x), nm = medOf(nb, m.f), tm = medOf(topic, m.f);
  const r = v != null && nm ? v / nm : null;
  const cls = r == null ? "" : r >= 1.1 ? "t-sky" : r <= 0.9 ? "t-gold" : "";
  return tile(m.label, v != null ? m.show(v) : "–", r != null ? (r - 1) * 100 : null, true,
    `${m.level && v != null ? m.level(v)[0] + " · " : ""}around it ${nm != null ? m.show(nm) : "–"}${topic.length ? ` · topic ${tm != null ? m.show(tm) : "–"}` : ""}`, cls, `${m.tip} “Around it” = the median of the videos uploaded just before and after${topic.length ? "; “topic” = your videos on the same topic" : ""}.`);
}

function verdict(x, nb, topic) {
  const base = nb.length >= 3 ? nb : [...nb, ...topic];
  const ratio = k => { const v = MET[k].f(x), m = medOf(base, MET[k].f); return v == null || !m ? null : v / m; };
  const line = (k, what) => `${MET[k].label} ${MET[k].show(MET[k].f(x))} vs ${MET[k].show(medOf(base, MET[k].f))} for the videos around it${what ? ": " + what : ""}`;
  const ctr = ratio("ctr"), ret = ratio("ret"), conv = ratio("conv"), impr = ratio("impr");
  const issues = [];
  if (ctr != null && ctr < 0.85) issues.push({ sev: 1 - ctr, label: "Packaging problem", why: line("ctr"),
    fix: "Test a new thumbnail and title (Studio → Test & Compare). The people who click are fine; too few click." });
  if (ret != null && ret < 0.85) {
    const drop = retention?.id === x.id && retention.drop ? ` The biggest drop is at ${retention.drop}.` : "";
    issues.push({ sev: 1 - ret, label: "Hook problem", why: line("ret"),
      fix: `Viewers click, then leave early. Get to the promise inside the first 15 seconds and cut what sits before the drop in the next script.${drop}` });
  }
  const h = hold30(x);
  if (h != null && h < 50 && !(ret != null && ret < 0.85)) issues.push({ sev: (50 - h) / 100, label: "Intro problem",
    why: `${Math.round(h)}% still watching at 30 seconds. YouTube counts 50%+ as an above-typical intro`,
    fix: "The first 30 seconds don't confirm what the title promised. Rewrite the first two sentences of the next script to restate the promise." });
  if (conv != null && conv < 0.7) issues.push({ sev: (1 - conv) * 0.7, label: "Conversion problem", why: line("conv"),
    fix: "Views aren't turning into subscribers. Give one specific reason to subscribe mid-video, tied to the next video on the channel." });
  if (impr != null && impr < 0.6 && (ctr == null || ctr >= 0.85)) issues.push({ sev: (1 - impr) * 0.8, label: "Reach problem", why: line("impr"),
    fix: "YouTube showed it to far fewer people than usual. Retitle toward a term your viewers search, and point a stronger video's end screen at it." });
  issues.sort((a, b) => b.sev - a.sev);
  const nbScore = medOf(nb, MET.score.f), weak = nbScore != null && nbScore < 0.8;
  const strengths = ["ctr", "ret", "conv", "d7"].filter(k => (ratio(k) ?? 0) >= 1.15).map(k => line(k));
  if (!issues.length) {
    if ((x.score || 0) >= 2) return { cls: "win", tag: "Verdict", label: "Winner",
      fix: `It did ${x.score.toFixed(1)}× your median at the time (engaged views). Make the next video on the same topic with a new angle, and point end screens here.`, reasons: strengths };
    // Fine against its neighbours, but under your own long-run medians: the dip is a period, not this video
    const r = lowRet(x), c = lowCtr(x);
    if (r || c) return { cls: "ok", tag: "Verdict", label: "In line, but below your usual " + (r ? "retention" : "CTR"),
      fix: r ? `No worse than the videos around it, but ${Math.round(x.avd_pct)}% retention is under the ${Math.round(x.retBar)}% your videos of similar length hold. Tighten openings in the next scripts.`
        : `No worse than the videos around it, but ${x.ctr.toFixed(1)}% CTR is under your ${myChannel.ctrBar.toFixed(1)}% median. Push thumbnails harder across the board.`, reasons: strengths };
    return { cls: "ok", tag: "Verdict", label: "Healthy", fix: "Nothing stands out against the videos around it. Leave it and spend the effort on the next upload.", reasons: strengths };
  }
  return { cls: "bad", tag: "Main problem", label: issues[0].label, fix: issues[0].fix,
    reasons: issues.map(i => i.why).concat(weak ? [`The videos around it averaged ${nbScore.toFixed(2)}× too: part of this is a weak period, not just this video.`] : []) };
}

function trafficHTML() {
  if (!deepDive || deepDive.id !== openVideoId || deepDive.loading) return `<p class="hint">Loading…</p>`;
  if (deepDive.error) return `<p class="hint">Not available: ${esc(deepDive.error.slice(0, 140))}</p>`;
  const t = deepDive.traffic, tot = t.sources.reduce((a, r) => a + r[1], 0), chTot = (myChannel.traffic || []).reduce((a, r) => a + r.views, 0);
  const ch = k => { const r = (myChannel.traffic || []).find(r => r.insightTrafficSourceType === k); return r && chTot ? r.views / chTot * 100 : null; };
  const max = Math.max(1, ...t.sources.map(r => r[1] / tot * 100), ...t.sources.map(r => ch(r[0]) || 0));
  return `${t.sources.slice(0, 8).map(([k, v]) => { const share = v / tot * 100, c = ch(k);
    return `<div class="tsrc"><span class="blabel">${esc(TRAFFIC[k] || k)}</span>
      <span class="btrack"><i style="width:${(share / max * 100).toFixed(1)}%"></i>${c != null ? `<b style="left:${(c / max * 100).toFixed(1)}%" title="Channel: ${c.toFixed(0)}%"></b>` : ""}</span>
      <span class="bval">${share.toFixed(0)}%${c != null ? ` <small>· ch ${c.toFixed(0)}%</small>` : ""}</span></div>`; }).join("") || `<p class="hint">No traffic yet.</p>`}
    <div class="subhead">Search terms that found it</div>
    ${t.terms.length ? bars(t.terms.slice(0, 10).map(([q, v]) => ({ q, v })), r => r.q, r => r.v) : `<p class="hint">None recorded.</p>`}`;
}

function videoPageHTML() {
  holdReady();   // 30-second hold for this video and its neighbours
  const x = myChannel.videos.find(v => v.id === openVideoId);
  if (!x) return `<div class="empty"><h2>Video not found</h2>It isn't one of your long-form videos, or Videos needs a refresh.<br><br><a class="btn" href="/channel#videos">All videos</a></div>`;
  const { nb, topic } = compSet(x), v = verdict(x, nb, topic);
  const loading = !deepDive || deepDive.id !== openVideoId || deepDive.loading;
  return `<a class="back" href="/channel#videos">← All videos</a>
  <div class="box vhead"><a href="${x.url}" target="_blank" rel="noopener"><img src="https://i.ytimg.com/vi/${x.id}/mqdefault.jpg" alt=""></a>
    <div><h2>${esc(x.title)}</h2><div class="vmeta"><span>${x.published}</span><span>${dur(x.seconds)}</span>
      ${x.topic ? `<span class="pill strong">${esc(x.topic)}</span>` : ""}
      ${x.diag ? `<span class="pill diag-${x.diag}" title="${DIAG[x.diag].tip}">${DIAG[x.diag].label}</span>` : ""}
      ${repackagedPill(x.id)}
      <a href="https://studio.youtube.com/video/${x.id}/analytics" target="_blank" rel="noopener">Studio ↗</a>
      <a href="${x.url}" target="_blank" rel="noopener">YouTube ↗</a></div></div>
    <button class="rbtn ${loading ? "busy" : ""}" data-deep-fresh title="Fetch this video's curves, traffic and retention again"><span>↻</span> Refresh</button></div>
  <div class="row r-verdict">
    <div class="box dark-box verdict ${v.cls}"><span class="v-tag">${v.tag}</span><div class="v-label">${v.label}</div>
      <p class="v-fix">${esc(v.fix)}</p>${v.reasons.length ? `<ul>${v.reasons.map(r => `<li>${esc(r)}</li>`).join("")}</ul>` : ""}</div>
    <div class="kpis four">${METRICS.map(m => compareTile(m, x, nb, topic)).join("")}</div>
  </div>
  <div class="row r-two">
    <div class="box"><div class="box-h"><h2>Launch</h2>${info(`Cumulative engaged views, first ${Math.min(90, ageDays(x))} days.`)}</div>
      <div class="chart" id="launchChart"></div>
      <div class="legend"><span><i></i>This video</span><span><i class="med"></i>Median of the 10 around it</span><span><i class="peer"></i>Each of them</span></div></div>
    <div class="box"><div class="box-h"><h2>Still being found?</h2>${info("Daily views, last 90 days.")}</div>
      <div class="chart" id="recentChart"></div></div>
  </div>
  <div class="row r-two">
    <div class="box"><div class="box-h"><h2>Retention</h2>${info("The share of viewers still watching at each point.")}</div>
      <div class="chart" id="retChart"></div><p class="hint" id="retNote" style="margin-top:8px"></p></div>
    <div class="box"><div class="box-h"><h2>Traffic</h2>${info(`Lifetime views by source. Bar = this video. Tick = your channel's last ${myChannel.profile_days} days.`)}</div>${trafficHTML()}</div>
  </div>
  <div class="box"><div class="box-h"><h2>Around it</h2>${info("The 5 videos before and after, in upload order.")}</div>
    ${videoTable([...nb, x].sort((a, b) => -byNewest(a, b)), x.id)}</div>
  ${topic.length ? `<div class="box"><div class="box-h"><h2>Same topic</h2><small>${esc(x.topic)}</small>${info("Your most recent videos on this topic.")}</div>${videoTable(topic)}</div>` : ""}`;
}


async function loadDeep(id, fresh = false) {
  const x = myChannel?.videos?.find(v => v.id === id); if (!x) return;
  diagnose();
  const { nb, topic } = compSet(x);
  deepDive = { id, loading: true };
  loadRetention(id, fresh);
  if (view === "video") renderMeView();
  try {
    const r = await (await fetch(`/api/mychannel/video?id=${id}&peers=${[...nb, ...topic].map(v => v.id).join(",")}${fresh ? "&fresh=1" : ""}`)).json();
    deepDive = r.error ? { id, error: r.error } : r;
  } catch (e) { deepDive = { id, error: String(e) }; }
  if (view === "video" && openVideoId === id) renderMeView();
}


// Biggest drop: steepest fall over ~3 points, ignoring the first 5% (everyone skims the intro) and the end card
function findDrop(pts) {
  let worst = null;
  for (let i = 3; i < pts.length; i++) {
    if (pts[i].t < 0.05 || pts[i].t > 0.95) continue;
    const fall = pts[i - 3].watching - pts[i].watching;
    if (!worst || fall > worst.fall) worst = { i, fall };
  }
  return worst && worst.fall > 0.02 ? pts[worst.i] : null;
}
async function loadRetention(id, fresh = false) {
  retention = { id, loading: true }; if ($("retChart")) drawRetention();
  try {
    const r = await (await fetch(`/api/mychannel/retention?video=${id}${fresh ? "&fresh=1" : ""}`)).json();
    retention = r.error ? { id, error: r.error } : { ...r, id };
    const vid = myChannel?.videos?.find(v => v.id === id), drop = retention.points?.length ? findDrop(retention.points) : null;
    if (drop && vid) retention.drop = mmss(drop.t * vid.seconds);
  } catch (e) { retention = { id, error: String(e) }; }
  if (view === "video" && openVideoId === id && myChannel?.updated) renderMeView();
}

PAGES.video = videoPageHTML;
