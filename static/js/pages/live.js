// Channel → Live count (/channel#live): your subscriber count right now.
// YouTube only gives apps a count rounded down to 3 digits (25,600), so the big number is worked out:
//   the exact total from Analytics (runs a few days behind) + your recent daily pace since then,
//   kept inside the range YouTube's rounded count allows. It never moves just for show.

const LIVE_EVERY = 60;       // seconds between checks, only while this view is open and visible (1 quota unit each)
let liveSubs = null;         // /api/mychannel/subs: {public, counted, through, days: [[day, net]]}
let liveError = "", liveChecked = 0, liveBusy = false;

async function loadLive() {
  if (liveBusy) return;
  liveBusy = true;
  try { liveSubs = await getJSON("/api/mychannel/subs"); liveError = ""; }
  catch (e) { liveError = e.message; }
  liveBusy = false; liveChecked = Date.now();
  if (view === "live") renderMeView();
}

// Average net subscribers a day over the counted days we have (the last 7)
const livePace = s => s.days.length ? s.days.reduce((a, [, net]) => a + net, 0) / s.days.length : 0;

function liveCount(s) {
  if (s.counted == null) return { n: s.public, estimated: false };
  // YouTube's days end at midnight Pacific time, 08:00 UTC in winter
  const since = Math.max(0, (Date.now() - new Date(s.through + "T08:00:00Z")) / 864e5 - 1);
  const step = 10 ** Math.max(0, String(s.public).length - 3);   // 25,600 means 25,600 to 25,699
  const guess = Math.round(s.counted + livePace(s) * since);
  return { n: Math.min(s.public + step - 1, Math.max(s.public, guess)), estimated: true };
}

const whole = n => Math.round(n).toLocaleString("en-US");
const signed = n => (n >= 0 ? "+" : "−") + whole(Math.abs(n));

function liveHTML() {
  if (!liveSubs) {
    if (!liveChecked) loadLive();
    return `${meHead()}<div class="box live"><p class="hint">${liveError ? `Couldn't get the count: ${esc(liveError)}` : "Getting your count…"}</p></div>`;
  }
  const s = liveSubs, { n, estimated } = liveCount(s), pace = livePace(s);
  const size = 10 ** Math.max(0, String(n).length - 2), goal = (Math.floor(n / size) + 1) * size, left = goal - n;
  const done = (n - (goal - size)) / size * 100, days = pace > 0 ? Math.ceil(left / pace) : null;
  const week = s.days.reduce((a, [, net]) => a + net, 0);
  return `${meHead()}
  <div class="box live">
    <div class="live-label"><i class="live-dot ${liveError ? "off" : ""}"></i> Subscribers now${estimated ? " (estimate)" : ""}
      ${info(estimated ? `The exact total up to ${shortDate(s.through)}, plus your average of ${pace.toFixed(1)} a day since then. Kept within YouTube's public count. YouTube doesn't give apps the exact live number.`
        : "YouTube's public count, rounded down. The exact total isn't available right now.")}</div>
    <div class="live-n">${whole(n)}</div>
    <div class="live-goal"><div class="live-bar"><i style="width:${done.toFixed(1)}%"></i></div>
      <div class="live-ends"><span>${whole(goal - size)}</span><span>${whole(left)} to go</span><span>${whole(goal)}</span></div></div>
    <p class="hint">${liveError ? `Last check failed: ${esc(liveError)}. Trying again every minute.`
      : `Checked at ${new Date(liveChecked).toLocaleTimeString([], { timeStyle: "short" })}`}</p>
  </div>
  <div class="kpis four">
    ${tile("Public count", whole(s.public), null, true, "rounded down by YouTube", "t-sky", `What viewers see on your channel. Checked every ${LIVE_EVERY} seconds while this page is open.`)}
    ${tile("Exact count", s.counted != null ? whole(s.counted) : "–", null, true, s.through ? `up to ${shortDate(s.through)}` : "not available", "t-lemon", "Every subscriber gained minus every one lost, from YouTube Analytics, which runs a few days behind.")}
    ${tile(`Last ${s.days.length || 7} counted days`, s.days.length ? signed(week) : "–", null, true, s.days.length ? `${pace.toFixed(1)} a day` : "", "t-gold", "Subscribers gained minus lost. This pace drives the estimate.")}
    ${tile(`Reach ${whole(goal)}`, days ? `~${whole(days)} day${days > 1 ? "s" : ""}` : "–", null, true, days ? "at this pace" : "not growing at this pace", "t-deep", "The subscribers left to go, divided by your current daily pace.")}
  </div>`;
}

const liveDue = () => { if (view === "live" && !document.hidden && myChannel?.updated && Date.now() - liveChecked >= LIVE_EVERY * 1000 - 500) loadLive(); };
setInterval(liveDue, 5000);
document.addEventListener("visibilitychange", liveDue);
addEventListener("hashchange", () => setTimeout(liveDue));

PAGES.live = liveHTML;
