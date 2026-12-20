// Dashboard (/dashboard): the glance. Channel health, 'Do this next', the last 28 days, and what competitors and the scout turned up.

// ---------- channel health: five parts, each 0–100, weighted ----------
function health() {
  const p = myChannel.pulse || {}, c = p.current || {}, q = p.previous || {}, days = p.days || 28;
  const vids = [...(myChannel.videos || [])].sort(byNewest), recent = vids.slice(0, 5), comps = [];
  const views = r => r.engagedViews ?? r.views, vd = pctDelta(views(c), views(q));
  comps.push({ key: "momentum", label: "Momentum", w: .25, score: vd == null ? null : lerp(vd, [[-50, 0], [0, 50], [50, 100]]),
    value: vd == null ? "–" : (vd > 0 ? "+" : "") + vd.toFixed(0) + "%", note: `engaged views, last ${days} days vs the ${days} before` });
  // Sub growth on engaged views: 10 per 1K is about this channel's normal, 25+ is a best-video rate
  const net = (c.subscribersGained || 0) - (c.subscribersLost || 0), conv = views(c) ? net / views(c) * 1000 : null;
  comps.push({ key: "growth", label: "Sub growth", w: .2, score: conv == null ? null : lerp(conv, [[0, 0], [5, 30], [10, 55], [15, 75], [25, 100]]),
    value: conv == null ? "–" : conv.toFixed(1) + " / 1K", note: `net subscribers per 1K engaged views, last ${days} days` });
  // Packaging and retention are judged against your own medians, not fixed lines
  const ctr = ctrWindows(days).cur, ctrRel = ctr != null && myChannel.ctrBar ? ctr / myChannel.ctrBar : null;
  comps.push({ key: "ctr", label: "Packaging", w: .2, score: ctrRel == null ? null : lerp(ctrRel, [[0.6, 0], [0.85, 40], [1, 60], [1.25, 100]]),
    value: ctr == null ? "–" : ctr.toFixed(1) + "% CTR", note: `last ${days} days vs your ${myChannel.ctrBar?.toFixed(1)}% median per video` });
  const recentRet = recent.filter(x => x.retRel != null), retRel = recentRet.length ? median(recentRet.map(x => x.retRel)) : null;
  comps.push({ key: "retention", label: "Retention", w: .2, score: retRel == null ? null : lerp(retRel, [[0.7, 0], [0.9, 40], [1, 60], [1.2, 100]]),
    value: retRel == null ? "–" : retRel.toFixed(2) + "×", note: "last 5 uploads vs your videos of similar length (1.00× = same)" });
  const last = vids[0] ? ageDays(vids[0]) : null, n28 = vids.filter(x => ageDays(x) < 28).length;
  comps.push({ key: "rhythm", label: "Upload rhythm", w: .15, score: last == null ? null : clamp(n28 / 4 * 100 - Math.max(0, last - 8) * 6),
    value: `${n28} in 28 days`, note: last == null ? "" : `last long-form upload ${last} day${last === 1 ? "" : "s"} ago · target: weekly` });
  const scored = comps.filter(x => x.score != null), wsum = scored.reduce((a, x) => a + x.w, 0);
  return { total: wsum ? Math.round(scored.reduce((a, x) => a + x.score * x.w, 0) / wsum) : null, comps };
}

function healthCard(h) {
  const [lab, cls] = status(h.total);
  return `<div class="box health">
    <div><div class="hl-score">${h.total ?? "–"}<small>/100</small></div>
      <div class="hl-label">Channel health · <span class="st ${cls}">${lab}</span></div></div>
    <div class="hl-comps">${h.comps.map(c => {
      const k = status(c.score)[1];
      return `<div class="hl-row"><span class="hl-name">${c.label}</span>
        <span class="hl-track"><i class="${k}" style="width:${c.score == null ? 0 : Math.max(3, c.score)}%"></i></span>
        <span class="hl-val">${c.value}</span></div><div class="hl-note"><b class="st ${k}">${status(c.score)[0]}</b> · ${esc(c.note)}</div>`;
    }).join("")}</div></div>`;
}

// ---------- "Do this next": rule-based, ranked, one per video ----------
function actions(h) {
  const out = [], vids = [...(myChannel.videos || [])].sort(byNewest);
  const rhythm = h.comps.find(c => c.key === "rhythm");
  if (rhythm.score != null && rhythm.score < 60)
    out.push({ pri: 100 - rhythm.score, kind: "Upload", text: "Get the next long-form video out",
      why: `${rhythm.note.split(" · ")[0]}. Channel views follow uploads; gaps cost momentum.` });
  const recent = vids.filter(x => ageDays(x) <= 120);
  for (const x of recent) {
    const weight = Math.log10(Math.max(10, x.impressions || 10));
    if (x.diag === "repackage") out.push({ pri: 50 + weight * 5, id: x.id, kind: "Re-package", text: `New thumbnail & title for “${x.title}”`,
      why: `Holds ${Math.round(x.avd_pct)}% (your similar-length videos: ${Math.round(x.retBar)}%) but ${x.ctr.toFixed(1)}% CTR vs your ${myChannel.ctrBar.toFixed(1)}% median, on ${fmt(x.impressions)} impressions: viewers who click stay, too few click.` });
    if (x.diag === "hook") out.push({ pri: 45 + weight * 5, id: x.id, kind: "Fix the hook", text: `Study the opening of “${x.title}”`,
      why: `${x.ctr.toFixed(1)}% CTR (your median ${myChannel.ctrBar.toFixed(1)}%) but ${Math.round(x.avd_pct)}% retention vs ${Math.round(x.retBar)}% for your similar-length videos${hold30(x) != null ? `; ${Math.round(hold30(x))}% still there at 30 s` : ""}. The promise lands, the opening loses them. Fix it in the next script.` });
  }
  const judged = (myChannel.videos || []).filter(x => subsPer1k(x) != null && ev(x) >= 1000), medConv = medOf(judged, subsPer1k);
  for (const x of recent.filter(x => judged.includes(x)))
    if (medConv && subsPer1k(x) < medConv * 0.6) out.push({ pri: 42, id: x.id, kind: "Convert", text: `Give viewers of “${x.title}” a reason to subscribe`,
      why: `${subsPer1k(x).toFixed(1)} subscribers per 1K engaged views vs your ${medConv.toFixed(1)} median. Pin a comment and point the end screen at the next video.` });
  const win = (myChannel.videos || []).filter(x => ageDays(x) <= 365 && x.score >= 2).sort((a, b) => b.score - a.score)[0];
  if (win) out.push({ pri: 55, id: win.id, kind: "Double down", text: `Make another ${win.topic ? win.topic + " video" : "video"} like “${win.title}”`,
    why: `${win.score.toFixed(1)}× your median at the time (engaged views). Same topic, new angle.` });
  const seen = new Set();
  return out.sort((a, b) => b.pri - a.pri).filter(a => !a.id || (!seen.has(a.id) && seen.add(a.id))).slice(0, 4);
}

function actionsCard(list) {
  return `<div class="box dark-box"><div class="box-h"><h2>Do this next</h2></div>
    ${list.length ? `<ol class="todo">${list.map(a => `<li><span class="todo-kind">${a.kind}</span><b>${esc(a.text)}</b>
      <small>${esc(a.why)}</small>${a.id ? `<a class="pill-btn" href="${vlink(a.id)}">Open video</a>` : ""}</li>`).join("")}</ol>`
      : `<p>Nothing urgent. Keep the rhythm.</p>`}</div>`;
}


function dashHTML() {
  // Top row = what matters most: how the channel is doing, and what to do about it
  const h = health(), latest = [...myChannel.videos].sort(byNewest).slice(0, 5);
  return `${meHead()}
  <div class="row r-hero"><div class="hero-left">${healthCard(h)}
      <div class="box-h"><h2>Last ${myChannel.pulse?.days || 28} days</h2>${rb("pulse")}<small>vs the ${myChannel.pulse?.days || 28} days before</small></div>
      ${renderPulse()}</div>
    ${actionsCard(actions(h))}</div>
  <div class="box"><div class="box-h"><h2>Where the last ${myChannel.pulse?.days || 28} days went</h2><small>reach → click → hold → convert</small><span class="spacer"></span>
    <a class="link" href="/channel#deep">Deep analysis →</a></div>${chainHTML()}</div>
  <div class="row r-split">
    <div class="box"><div class="box-h"><h2>Latest uploads</h2><span class="spacer"></span>
      <a class="link" href="/channel#videos">All videos →</a></div>${videoTable(latest, null, true)}</div>
    <div class="box"><div class="box-h"><h2>Competitor moves</h2><small>their best uploads, last 30 days</small><span class="spacer"></span>
      <a class="link" href="/competitors">Competitors →</a></div>${competitorMoves()}</div>
  </div>
  <div class="box"><div class="box-h"><h2>Fresh ideas</h2><small>top new outliers for your audience</small><span class="spacer"></span>
    <a class="link" href="/ideas">Ideas →</a></div>${freshIdeas()}</div>`;
}

// Competitors' recent videos that beat their own average the most
function competitorMoves() {
  const data = competitorsFor();
  if (!data) return `<p class="hint">Loading competitors…</p>`;
  if (data.error) return `<p class="hint">Not available: ${esc(data.error)}</p>`;
  const recent = allCompetitorVideos(data).filter(v => ageDays(v) <= 30 && ageDays(v) >= 3).sort((a, b) => b.score - a.score).slice(0, 5);
  return recent.length ? compVideoList(recent) : `<p class="hint">No uploads from ${esc(data.group)} competitors in the last 30 days.</p>`;
}

function freshIdeas() {
  const fresh = (appState.signals || []).filter(s => s.status === "New").sort((a, b) => forYou(b) - forYou(a)).slice(0, 4);
  if (!fresh.length) return `<p class="hint">No new ideas. Run the scout on the Ideas page.</p>`;
  return `<div class="idea-strip">${fresh.map(s => `<a class="idea" href="${esc(s.url)}" target="_blank" rel="noopener">
      <img loading="lazy" src="https://i.ytimg.com/vi/${s.video_id}/mqdefault.jpg" alt="">
      <b>${esc(s.title)}</b><small>${esc(s.channel || "")} · <span class="badge ${tier(s.score)}">${s.score.toFixed(0)}×</span></small></a>`).join("")}</div>`;
}

PAGES.dash = dashHTML;
