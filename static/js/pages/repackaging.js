// Channel → Repackaging (/channel#repackaging): which videos are worth a new title or thumbnail,
// and whether the ones you changed got a better CTR. The verdicts are worked out in
// outlier_lab/repackaging.py; changes are noticed on each refresh, or added here by hand.

let repack = null;   // /api/repackaging: {changes, outlook, through, started} | {loading} | {error}
let rpEditing = null;   // id of the change open in the dialog; null = adding one

const VERDICTS = {
  better: ["Likely better", "good"], worse: ["Likely worse", "bad"], same: ["No clear change", ""],
  early: ["Too early", "wait"], unknown: ["Can't tell", ""],
};
const WHAT = { title: "New title", thumbnail: "New thumbnail", both: "New title + thumbnail" };

async function loadRepack() {
  repack = { loading: true };
  try { repack = await getJSON("/api/repackaging"); } catch (e) { repack = { error: e.message }; }
  repack.from = myChannel?.updated;
  if (view === "repackaging" || view === "video") renderMeView();
}
// Loads the first time it's needed, and again after the channel data has been refreshed
const repackReady = () => { if (!repack || (!repack.loading && repack.from !== myChannel?.updated)) loadRepack(); return !!repack?.changes; };

const verdictPill = c => `<span class="pill rp-${VERDICTS[c.verdict][1] || "flat"}">${VERDICTS[c.verdict][0]}</span>`;
const pc = n => (n >= 0 ? "+" : "−") + Math.abs(Math.round(n)) + "%";
const daysText = n => `${n} day${n === 1 ? "" : "s"}`;

// On the video's own page: its latest change
function repackagedPill(id) {
  const c = repackReady() && repack.changes.find(c => c.video_id === id);
  return c ? `<a class="rp-link" href="#repackaging">Repackaged ${shortDate(c.changed_on)}</a>${verdictPill(c)}` : "";
}

// ---------- worth changing now ----------
function worthChanging() {
  const rows = myChannel.videos.map(v => ({ v, o: repack.outlook[v.id] }))
    .filter(r => r.o?.wait && myChannel.ctrBar != null && r.o.ctr < myChannel.ctrBar)
    // Holds viewers but doesn't get the click = the best case for new packaging; then by traffic
    .sort((a, b) => (b.v.diag === "repackage") - (a.v.diag === "repackage") || b.o.per_day - a.o.per_day);
  if (!rows.length) return `<p class="hint">No weak video gets enough impressions for a verdict right now.</p>`;
  return `<div class="rp-list"><div class="rp-row head"><span></span><span>Video</span>
      <span class="num">CTR ${info("The last 28 days of reports, without the video's first week.")}</span>
      <span class="num">Shown a day ${info("Average impressions a day, last 28 days of reports.")}</span>
      <span class="num">Verdict in ${info("The soonest a 50% better CTR would show, at today's traffic. A smaller lift takes longer.")}</span></div>
    ${rows.map(({ v, o }) => `<a class="rp-row" href="${vlink(v.id)}"><img loading="lazy" src="https://i.ytimg.com/vi/${v.id}/mqdefault.jpg" alt="">
      <span><span class="vt">${esc(v.title)}</span>${v.diag ? `<span class="pill diag-${v.diag}">${DIAG[v.diag].label}</span>` : ""}</span>
      <span class="num">${o.ctr.toFixed(1)}%</span><span class="num">${whole(o.per_day)}</span><span class="num">~${daysText(o.wait)}</span></a>`).join("")}</div>`;
}

// ---------- one change ----------
function packaging(c, side) {
  // what you say didn't change is shown as it is now
  const thumb = c[side + "_thumb"] || (c.what === "title" ? c.new_thumb : null), title = c[side + "_title"] || (c.what === "thumbnail" ? c.new_title : null), word = side === "old" ? "Before" : "After", s = c[side === "old" ? "before" : "after"];
  return `<div class="rp-side"><small>${word}</small>
    ${thumb ? `<img loading="lazy" src="/my-thumb/${c.video_id}-${thumb}.jpg" alt="${word}">` : `<div class="rp-noimg">Thumbnail not saved</div>`}
    <span class="vt">${title ? esc(title) : `<i>Title not saved</i>`}</span>
    <b>${s.ctr != null ? s.ctr.toFixed(1) + "%" : "–"}</b><small>${whole(s.impressions)} impressions, ${daysText(s.days)}</small></div>`;
}
function changeCard(c) {
  const settled = c.verdict === "better" || c.verdict === "worse";
  const next = c.verdict === "early" ? (c.needed ? `About ${whole(c.needed)} more impressions needed, roughly ${daysText(c.wait)}.` : `Needs about ${daysText(Math.max(1, c.wait))} more.`)
    : c.verdict === "better" ? "Keep it." : c.verdict === "worse" ? "Put the old one back, or try another." : c.why;
  return `<div class="box rp-card"><div class="rp-top">${verdictPill(c)}
      ${settled || c.verdict === "same" ? `<b>${pc(c.lift)} CTR</b>${info(`The true change is probably between ${pc(c.low)} and ${pc(c.high)}. ${c.channel ? `The rest of your channel moved ${pc(c.channel)} over the same days, which is taken out. ` : ""}This is before-and-after, not an A/B test: about 1 in 10 untouched videos looked changed in testing.`)}` : ""}
      <span class="spacer"></span><button class="link" data-rp-edit="${c.id}">Correct</button><button class="link" data-rp-remove="${c.id}">Remove</button></div>
    <div class="rp-what">${WHAT[c.what]}, ${shortDate(c.changed_on)}${c.source === "auto" && c.since < c.changed_on ? ` ${info(`Noticed on ${shortDate(c.changed_on)}, and made some time since ${shortDate(c.since)}. Those days are left out of the comparison.`)}` : ""}
      · <a class="link" href="${vlink(c.video_id)}">Open video</a></div>
    <div class="rp-sides">${packaging(c, "old")}<span class="rp-arrow" aria-hidden="true">→</span>${packaging(c, "new")}</div>
    <p class="hint">${esc(next)}</p></div>`;
}

function repackagingHTML() {
  if (!repackReady()) return `${meHead()}<p class="hint">${repack?.error ? `Not available: ${esc(repack.error)}` : "Loading…"}</p>`;
  const running = repack.changes.filter(c => !c.done), finished = repack.changes.filter(c => c.done);
  const cards = list => `<div class="row r-two">${list.map(changeCard).join("")}</div>`;
  return `${meHead()}
  <div class="box-h sec"><h2>Your changes</h2>${info(`Each refresh compares your titles and thumbnails with the last saved copy. A change is judged on up to 28 days before and after it.${repack.through ? ` CTR reports run to ${shortDate(repack.through)}.` : ""}`)}
    <span class="spacer"></span><button class="btn" data-rp-add>Add a change</button></div>
  ${running.length ? cards(running) : `<div class="box"><p class="hint">${repack.started ? `Nothing being judged. Watching for new titles and thumbnails since ${shortDate(repack.started)}.` : "Press Refresh all once to start watching for new titles and thumbnails."}</p></div>`}
  <div class="box"><div class="box-h"><h2>Worth changing now</h2>${info(`Videos under your median CTR (${myChannel.ctrBar?.toFixed(1) ?? "–"}%) that get enough impressions for a verdict within 28 days. “Re-package” ones come first: they hold viewers but don't get the click.`)}</div>${worthChanging()}</div>
  ${finished.length ? `<div class="box-h sec"><h2>Finished</h2>${info("28 days are up, or the video was changed again.")}</div>${cards(finished)}` : ""}`;
}

// ---------- add, correct, remove ----------
function openRepackDialog(change = null) {
  rpEditing = change?.id ?? null;
  $("rpTitle").textContent = change ? "Correct this change" : "Add a change";
  $("rpVideoRow").hidden = $("rpOldRow").hidden = !!change;
  $("rpVideo").innerHTML = [...myChannel.videos].sort(byNewest).map(v => `<option value="${v.id}">${esc(v.title)}</option>`).join("");
  const now = new Date(), local = new Date(now - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  $("rpDate").max = local; $("rpDate").value = change?.changed_on || local;
  $("rpWhat").value = change?.what || "thumbnail"; $("rpOld").value = ""; $("rpError").hidden = true;
  $("rpDialog").showModal();
}
$("rpCancel").onclick = () => $("rpDialog").close();
$("rpForm").onsubmit = async e => {
  e.preventDefault();
  const body = { video_id: $("rpVideo").value, date: $("rpDate").value, what: $("rpWhat").value, old_title: $("rpOld").value };
  try {
    repack = { ...await getJSON("/api/repackaging" + (rpEditing != null ? "/" + rpEditing : ""), { method: "POST", body }), from: myChannel.updated };
    $("rpDialog").close(); renderMeView();
  } catch (err) { $("rpError").textContent = err.message; $("rpError").hidden = false; }
};
$("meView").addEventListener("click", async e => {
  if (e.target.closest("[data-rp-add]")) return openRepackDialog();
  const edit = e.target.closest("[data-rp-edit]"), remove = e.target.closest("[data-rp-remove]");
  if (edit) openRepackDialog(repack.changes.find(c => c.id === +edit.dataset.rpEdit));
  if (remove && confirm("Remove this change from the log? Nothing changes on YouTube.")) {
    try { repack = { ...await getJSON("/api/repackaging/" + remove.dataset.rpRemove, { method: "DELETE" }), from: myChannel.updated }; renderMeView(); }
    catch (err) { toast(err.message, true); }
  }
});

PAGES.repackaging = repackagingHTML;
