// Competitors: loading their data, and the helpers the Dashboard and both Competitors pages share.
// Competitors = one group of the Ideas watchlist (Direct by default; switch it on the Competitors page).
// Only public numbers exist for other channels: views, upload dates and lengths.

let competitors = null;   // {group, groups, channels, errors} | {loading} | {error}
const MIN_SCORE_AGE = 3;  // days: a younger video's views are still climbing, so its score isn't judged yet

const competitorGroup = () => { try { return localStorage.getItem("compGroup") || "Direct"; } catch { return "Direct"; } };

// The loaded data, or null while loading (starts the load the first time it's asked for)
function competitorsFor() {
  if (!competitors || (!competitors.loading && !competitors.error && competitors.group !== competitorGroup())) loadCompetitors();
  return competitors?.loading ? null : competitors;
}

async function loadCompetitors(fresh = false) {
  const group = competitorGroup();
  competitors = { loading: true, group };
  try {
    competitors = await getJSON(`/api/competitors?group=${encodeURIComponent(group)}${fresh ? "&fresh=1" : ""}`);
  } catch (e) {
    competitors = { error: e.message, group };
  }
  if (["dash", "competitors", "competitor"].includes(view)) renderMeView();
}

// One channel: from the group if it's in there, else fetched on its own
async function loadOneCompetitor(id) {
  const r = await getJSON(`/api/competitors?id=${id}`);
  if (r.channels?.[0]) (competitors.extra ||= {})[id] = r.channels[0];
  else (competitors.extra ||= {})[id] = { error: Object.values(r.errors || {})[0] || "Not found" };
  if (view === "competitor") renderMeView();
}

function allCompetitorVideos(data) {
  return data.channels.flatMap(c => c.videos.map(v => ({ ...v, channel: c.title, channel_id: c.id })));
}

// Your videos scored the way competitors are: plain views ÷ the median of your earlier
// uploads (score_public). Your usual score uses engaged views, which they don't have.
const myPublicVideos = () => (myChannel.videos || []).map(v => ({ ...v, score: v.score_public ?? 0 }));

// ---------- summary numbers for one channel (theirs, or yours from myChannel) ----------
function channelSummary(videos, subscribers) {
  const judged = [...videos].filter(v => ageDays(v) >= MIN_SCORE_AGE).sort(byNewest).slice(0, 10);
  const last30 = videos.filter(v => ageDays(v) <= 30).length;
  const best = [...videos].filter(v => ageDays(v) >= MIN_SCORE_AGE && ageDays(v) <= 120).sort((a, b) => b.score - a.score)[0];
  const medViews = medOf(judged, v => v.views);
  return {
    uploads30: last30,
    medianViews: medViews,
    viewsPer1kSubs: subscribers ? medViews / subscribers * 1000 : null,
    medianScore: medOf(judged, v => v.score),
    outliers: videos.filter(v => ageDays(v) <= 120 && v.score >= 2).length,
    best,
  };
}

// ---------- a compact list of videos (thumbnail, title, channel, views, score) ----------
function scoreBadge(v) {
  if (ageDays(v) < MIN_SCORE_AGE) return `<span class="badge" title="Under ${MIN_SCORE_AGE} days old: too early to judge">new</span>`;
  const mixed = mixedBaseline(v) ? " · ⚠ after YouTube's 24 Aug view-count change, so this likely runs high" : "";
  return `<span class="badge ${tier(v.score) || (v.score >= 2 ? "lift" : "")}" title="${fmt(v.views)} views ÷ ${fmt(v.baseline)} median of the channel's earlier uploads${mixed}">${mixed ? "≈" : ""}${v.score.toFixed(1)}×</span>`;
}

function compVideoList(videos, showChannel = true) {
  return `<div class="clist">${videos.map(v => `<div class="crow">
      <a href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener"><img loading="lazy" src="https://i.ytimg.com/vi/${v.id}/mqdefault.jpg" alt=""></a>
      <span><a class="vt" href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener">${esc(v.title)}</a>
        <span class="vsub">${showChannel ? `<a href="/competitors#${v.channel_id}">${esc(v.channel)}</a> · ` : ""}${ago(v.published_at)} · ${dur(v.seconds)}</span></span>
      <span class="num">${fmt(v.views)}</span>
      <span class="num">${scoreBadge(v)}</span>
    </div>`).join("")}</div>`;
}

// ---------- title words: which words show up in a channel's best videos ----------
// Thai has no spaces, so titles are split with the browser's word segmenter.
const SEGMENTER = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("th", { granularity: "word" }) : null;
const STOP_WORDS = new Set(("the a an and or of to in on for with is are was be it this that you your i my me we our how what why when " +
  "from at by as do does can will just not no all more most than into about them they their its it's you're i'm " +
  "ที่ และ ของ ใน ให้ ได้ เป็น มี ไม่ จะ การ คุณ ผม กับ แบบ นี้ ก็ ไป มา ว่า คือ อย่าง ทำ เรา ถ้า แต่ จาก หรือ ทุก เลย ยัง กัน อยู่ แล้ว ๆ คน").split(" "));

function titleWords(title) {
  const parts = SEGMENTER ? [...SEGMENTER.segment(title.toLowerCase())].filter(s => s.isWordLike).map(s => s.segment)
    : title.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  return [...new Set(parts.filter(w => !STOP_WORDS.has(w) && !/^\d+$/.test(w) && (/[a-z]/.test(w) ? w.length >= 3 : w.length >= 2)))];
}

// Words that appear in at least `minN` videos, ranked by how far those videos beat the rest
function winningWords(videos, minN = 3) {
  const judged = videos.filter(v => ageDays(v) >= MIN_SCORE_AGE && v.baseline);
  const overall = medOf(judged, v => v.score) || 1, byWord = {};
  for (const v of judged) for (const w of titleWords(v.title)) (byWord[w] ||= []).push(v);
  return Object.entries(byWord).filter(([, vs]) => vs.length >= minN)
    .map(([word, vs]) => ({ word, n: vs.length, lift: medOf(vs, v => v.score) / overall }))
    .sort((a, b) => b.lift - a.lift);
}

function wordChips(words, mine) {
  if (!words.length) return `<p class="hint">Not enough videos to tell yet.</p>`;
  return `<div class="words">${words.map(w => `<span class="word ${w.lift >= 1.2 ? "up" : w.lift <= 0.8 ? "down" : ""}"
      title="${w.n} videos · ${w.lift.toFixed(2)}× their usual score${mine.has(w.word) ? " · you use it too" : ""}">
      ${esc(w.word)} <b>${w.lift.toFixed(1)}×</b>${mine.has(w.word) ? " <i>you</i>" : ""}</span>`).join("")}</div>`;
}

const myWords = () => new Set(myChannel.videos.flatMap(v => titleWords(v.title)));
