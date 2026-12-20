# Outlier Lab front end

No build step: `index.html` loads plain CSS and JS files in a fixed order. The JS files share one global scope, so a function in one file can be called from any file loaded after it.

## Where things live

The sidebar has four sections. Channel has its own menu across the top of the page.

| Section | Page (URL) | File |
| :--- | :--- | :--- |
| Dashboard | `#dash` | `js/pages/dashboard.js` (health score, "Do this next", competitor moves, fresh ideas) |
| Channel | Overview `#channel` | `js/pages/channel-overview.js` |
| | Videos `#channel/videos` | `js/pages/videos.js` |
| | Deep analysis `#channel/deep` | `js/pages/deep.js` (first 7 days, trends, topics, packaging, timing) |
| | Audience `#channel/audience` | `js/pages/audience.js` |
| | One video `#video/<id>` | `js/pages/video.js` |
| Competitors | All `#competitors` | `js/competitors/list.js` |
| | One channel `#competitor/<id>` | `js/competitors/channel.js` |
| Ideas | `#ideas` | `js/ideas/*.js` (the outlier scout) |
| Packaging | `#packaging` | `js/pages/packaging.js` + `css/packaging.css` (up to 3 thumbnail/title variants in a mock YouTube feed of your Promoted outliers: home, search, up next, mobile; nothing saved) |

Shared code:

- `js/core.js`: app state, formatting helpers, `api()` (calls that return the app state) and `getJSON()` (everything else).
- `js/channel/data.js`: `myChannel` (your channel's data) and the shared maths.
- `js/channel/widgets.js`: the video table and the channel header strip.
- `js/channel/view.js`: picks which page to draw, and the Channel menu.
- `js/competitors/data.js`: loads competitors, summary numbers, title-word analysis.
- `js/charts.js`: every chart (hand-built SVG), including the generic `lineChart` and `barChart`.
- `js/profile.js`: profile menu, theme, YouTube connection check.
- `js/main.js`: routing and start-up. Always loaded last.

Competitors are one group of the Ideas watchlist (Direct by default; switch it on the Competitors page). Their data comes from `/api/competitors` and is cached for 20 hours.

## Main globals

| Name | Holds |
| :--- | :--- |
| `appState` | Ideas data from `/api/state`: cards, channels, keywords, scout job status |
| `myChannel` | Your channel's data from `/api/mychannel` |
| `view`, `openVideoId` | Which page is open, and which video on the video page |
| `deepDive` | The open video's launch curves, traffic and recent views |
| `retention` | The open video's retention curve |
| `firstWeek` | First 7 days for every video: `[engaged views, subs, complete, plain views]` |
| `HOLD` | % still watching at 30 seconds, per video (`hold30(x)`) |
| `competitors`, `openCompetitorId` | Competitor data, and which competitor page is open |
| `youtube` | YouTube connection status (who is signed in) |

## The stats

Everything counts **engaged views** (`ev(x)` in `channel/data.js`). Plain views changed meaning on 24 Aug 2026 (autoplay counts) and run about 2x high on this channel.

- **Score**: engaged views ÷ the median engaged views of your earlier videos (`score_own` in `outlier_lab/my_channel.py`). Videos without engaged views yet are left unscored.
- **CTR bar**: your own median CTR (`myChannel.ctrBar`). Per-video CTR only covers the days the reach report has files for (`ctrSince()`).
- **Retention bar**: the median retention of your 15 videos closest in length (`x.retBar`, `x.retRel`).
- **Watch minutes per 1,000 impressions**: CTR × AVD minutes × 10 (`watchPer1k`).
- **The chain** (`chainHTML` in `channel/widgets.js`): impressions → CTR → AVD → net subs per 1K engaged views, last 28 days against the 28 before, with the link that fell furthest marked.
- Scout and competitor scores on videos published after 24 Aug 2026 carry a ≈ until 20 Feb 2027, because their baselines mix both view counts.
- Competitor scores and your row on the Competitors pages use the same maths: plain views ÷ the median of that channel's earlier uploads (`of.median_score`; yours is `score_public`). Plain views because that's all public data offers. The scout alone keeps the mean, since its 3×/5×/10× pass bars were set against it.
- Noise band (`NOISE` in `channel/data.js`): a video is only flagged for CTR or retention when it misses your own bar by more than 10% (for CTR, or two standard errors at its impressions if wider). Anything inside the band is "In line".

## CSS

Loaded in this order, and later files override earlier ones: `base` → `components` → `ideas` → `shell` → `pages` → `sections` → `profile` → `polish`. Keep `polish.css` last.
