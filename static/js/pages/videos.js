// Channel → Videos (/channel#videos): topic cards and the sortable table of every video.

let meSort = "newest";
function videosHTML() {
  const sorters = { score: x => x.score, views: x => ev(x), ctr: x => x.ctr ?? -1, avd: x => x.avd_pct ?? -1,
    conv: x => subsPer1k(x) ?? -1, subs: x => x.subs_gained ?? -1, newest: x => +new Date(x.published_at || x.published) };
  const groups = {};
  for (const x of myChannel.videos) (groups[x.topic || "other"] ||= []).push(x);
  const tints = ["t-sky", "t-lemon", "t-gold", "t-deep"];
  const ctrOf = x => (x.impressions || 0) >= MIN_IMPRESSIONS ? x.ctr : null;
  const topicCards = Object.entries(groups).sort((a, b) => medOf(b[1], x => x.score) - medOf(a[1], x => x.score)).map(([t, list], i) => {
    const sc = medOf(list, x => x.score), ct = medOf(list, ctrOf), rt = medOf(list, x => x.avd_pct);
    return `<button class="topic ${tints[i % 4]} ${vidTopic === t ? "on" : ""}" data-topic="${esc(t)}"><b>${esc(t)}</b>
      <span><strong>${list.length}</strong> videos · median <strong>${sc != null ? sc.toFixed(2) + "×" : "–"}</strong></span>
      <span>CTR ${ct != null ? ct.toFixed(1) + "%" : "–"} · retention ${rt != null ? Math.round(rt) + "%" : "–"}</span></button>`;
  }).join("");
  const vids = myChannel.videos.filter(x => !vidTopic || (x.topic || "other") === vidTopic).sort((a, b) => sorters[meSort](b) - sorters[meSort](a));
  return `${meHead()}
  <div class="box-h" style="margin:0 0 -8px"><h2>Topics</h2><small>median outlier score per topic · click to filter</small></div>
  <div class="topics">${topicCards}</div>
  <div class="box"><div class="box-h"><h2>${vidTopic ? esc(vidTopic) + " · " : ""}${vids.length} long-form videos</h2>${rb("videos")}${rb("ctr", "CTR")}
      ${vidTopic ? `<button class="link" data-topic="${esc(vidTopic)}">Show all</button>` : ""}<span class="spacer"></span>
      <select class="ctl" data-me-sort style="font-size:12px;padding:4px 12px">
        ${[["newest", "Newest"], ["score", "Outlier score"], ["views", "Engaged views"], ["ctr", "CTR"], ["avd", "Retention %"], ["conv", "Subs per 1K engaged views"], ["subs", "Subs gained"]]
          .map(([val, lab]) => `<option value="${val}" ${val === meSort ? "selected" : ""}>${lab}</option>`).join("")}
      </select></div>
    ${videoTable(vids)}
    ${myChannel.shorts ? `<p class="hint" style="margin-top:12px">${myChannel.shorts} Short(s) left out: everything here compares long-form videos.</p>` : ""}</div>`;
}

PAGES.videos = videosHTML;
