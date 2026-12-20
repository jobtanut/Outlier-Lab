// Ideas page: how well an outlier matches your viewers (0-100), built from your channel data.

// --- Audience fit: how well an outlier matches *your* viewers (0–100) ---
// Built from the My channel data: what viewers search, which topics your own outliers
// are about, which formats they reward, and which channels they also watch.
// Topic clusters are stems matched inside titles (Thai has no spaces, so substrings).
const FIT_CLUSTERS = {
  "money & freelance": ["หาเงิน", "รายได้", "ฟรีแลนซ์", "freelance", "fastwork", "รวย", "เงิน", "money", "income",
    "side hustle", "งานออนไลน์", "อาชีพเสริม", "ลงทุน", "invest", "wealth", "rich", "business", "ธุรกิจ",
    "remote job", "tax", "20s", "อายุ 20", "agency"],
  "creator & personal brand": ["content", "คอนเทนต์", "youtube", "ยูทูบ", "creator", "personal brand", "แบรนด์",
    "brand", "funnel", "views", "viral", "editing", "film", "1-person", "one person", "คนเดียว", "audience"],
  "discipline & self-change": ["วินัย", "monk mode", "discipline", "consisten", "นิสัย", "habit", "เปลี่ยนตัวเอง",
    "เปลี่ยนชีวิต", "พัฒนาตัวเอง", "self improvement", "journal", "comfort zone", "มั่นใจ", "confiden",
    "reinvent", "future self", "quit", "ลาออก", "ตื่นเช้า", "grit", "unfair advantage"],
  "time & focus": ["บริหารเวลา", "เวลา", "time", "focus", "โฟกัส", "สมาธิ", "productiv", "deep work", "flow",
    "social media", "detox", "โซเชียล", "dopamine", "โดพามีน", "doomscroll"],
  "learning & systems": ["เรียน", "learn", "study", "studying", "อ่าน", "สมอง", "brain", "ระบบ", "system", "เป้าหมาย",
    "goal", "intelligence", "memory", "forget", "remember", "iq", "psychology", "จิตวิทยา", "notebook", "to do"],
};
const FIT_EXPERIMENT = /ลอง|ผมลอง|\d+\s*(วัน|ปี|เดือน|days?|months?|years?)|i tried|tried|how i |experiment/i;
const FIT_HOWTO = /วิธี|how to|\d+\s*(วิธี|ข้อ|นิสัย|สิ่ง|ways|things|habits|tips|rules)|ขั้นตอน|step/i;
const FIT_ABSTRACT = /mindset|principle|ความลับ|ความฝัน|หลงทาง|ชนะตัวเอง|philosoph/i;
// Scripts your Thai/English audience can't read (Indic, Arabic, CJK, Cyrillic, Korean)
const FIT_FOREIGN = /[\u0900-\u0DFF\u0600-\u06FF\u3040-\u30FF\u4E00-\u9FFF\u0400-\u04FF\uAC00-\uD7AF]/;
let FIT = null;  // built from myChannel once My channel data is loaded

function buildFit() {
  if (!myChannel || !myChannel.videos) { FIT = null; return; }
  const has = (t, stems) => stems.some(w => t.toLowerCase().includes(w.toLowerCase()));
  // Cluster weight = search demand + proof from your own outliers, normalised to the strongest
  const raw = {};
  for (const [c, stems] of Object.entries(FIT_CLUSTERS)) {
    const demand = (myChannel.search_terms || []).filter(r => has(r.insightTrafficSourceDetail, stems)).reduce((a, r) => a + r.views, 0);
    const proof = myChannel.videos.filter(v => v.score >= 2 && has(v.title, stems)).reduce((a, v) => a + Math.log2(v.score), 0);
    // Taste: cards you promoted on this topic, minus half the ones you killed (never below 0)
    const n = st => appState.signals.filter(s => s.status === st && has(s.title, stems)).length;
    const taste = Math.max(0, n("Promoted") - 0.5 * n("Killed"));
    raw[c] = { demand, proof, taste };
  }
  const max = k => Math.max(1, ...Object.values(raw).map(r => r[k]));
  const maxD = max("demand"), maxP = max("proof"), maxT = max("taste");
  // Your viewers (demand + your own outliers) and your own picks count equally
  const weights = Object.fromEntries(Object.entries(raw).map(([c, r]) =>
    [c, 0.25 * r.demand / maxD + 0.25 * r.proof / maxP + 0.5 * r.taste / maxT]));
  const top = Math.max(...Object.values(weights));
  Object.keys(weights).forEach(c => weights[c] /= top);
  FIT = { weights, has, terms: (myChannel.search_terms || []).slice(0, 25).map(r => r.insightTrafficSourceDetail),
    channels: new Set((myChannel.suggested_from || []).map(c => c.channel_id)) };
}

// {score, reasons[]}; null when there's no channel data yet
function audienceFit(s) {
  if (!FIT) return null;
  const t = s.title, reasons = [];
  let topic = 0, topicName = "";
  for (const [c, stems] of Object.entries(FIT_CLUSTERS))
    if (FIT.has(t, stems) && FIT.weights[c] > topic) { topic = FIT.weights[c]; topicName = c; }
  if (topicName) reasons.push(`topic: ${topicName}`);
  const term = FIT.terms.find(q => t.toLowerCase().includes(q.toLowerCase()));
  const search = term ? 1 : 0;
  if (term) reasons.push(`viewers search “${term}”`);
  let format = 0.4;
  if (FIT_EXPERIMENT.test(t)) { format = 1; reasons.push("experiment format, your best performer"); }
  else if (FIT_HOWTO.test(t)) { format = 0.75; reasons.push("concrete how-to"); }
  else if (FIT_ABSTRACT.test(t)) { format = 0; reasons.push("abstract concept title: flops on your channel"); }
  const watched = FIT.channels.has(s.channel_id) ? 1 : 0;
  if (watched) reasons.push("your viewers already watch this channel");
  let score = Math.round(100 * (0.45 * topic + 0.2 * search + 0.2 * format + 0.15 * watched));
  if (FIT_FOREIGN.test(t)) { score = Math.round(score * 0.3); reasons.push("title in a language your viewers don't read"); }
  return { score, reasons };
}
// For you = fit × how far it clears its bar (log, so 1000× doesn't drown everything)
const forYou = s => { const f = audienceFit(s); return f ? f.score / 100 * (1 + Math.log2(Math.max(s.score / s.min_score, 1))) : 0; };
const fitPill = s => {
  const f = audienceFit(s); if (!f) return "";
  const cls = f.score >= 60 ? "fit-hi" : f.score >= 35 ? "fit-mid" : "fit-lo";
  return `<span class="pill ${cls}" title="${esc(f.reasons.join(" · ") || "No match with your audience profile")}">Fit ${f.score}</span>`;
};
