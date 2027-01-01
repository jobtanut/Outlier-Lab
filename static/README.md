# Outlier Lab front end

No build step. Each sidebar section is its own HTML page that loads only the CSS and JS it needs. The JS files on a page share one global scope, so a function in one file can be called from any file loaded after it.

## Pages

| Page | URL | HTML | Its scripts |
| :--- | :--- | :--- | :--- |
| Dashboard | `/dashboard` | `html/dashboard.html` | `js/pages/dashboard.js` (health score, "Do this next", competitor moves, fresh ideas) |
| Channel | `/channel` (Overview) | `html/channel.html` | `js/pages/channel-overview.js` |
| | `/channel#live` | | `js/pages/live.js` (subscriber count now, checked every minute while open) |
| | `/channel#videos` | | `js/pages/videos.js` |
| | `/channel#repackaging` | | `js/pages/repackaging.js` (title and thumbnail changes, and whether CTR moved) |
| | `/channel#deep` | | `js/pages/deep.js` (first 7 days, trends, topics, packaging, timing) |
| | `/channel#audience` | | `js/pages/audience.js` |
| | `/channel#video/<id>` | | `js/pages/video.js` |
| Competitors | `/competitors` | `html/competitors.html` | `js/competitors/list.js` |
| | `/competitors#<channel id>` | | `js/competitors/channel.js` |
| Ideas | `/ideas` (`#sources` opens the Sources drawer; `#youtube` / `#instagram` open one platform) | `html/ideas.html` | `js/ideas/*.js` (the outlier scout; `platform.js` holds which platform is showing, `instagram.js` everything only Instagram has) |
| Packaging | `/packaging` | `html/packaging.html` | `js/pages/packaging.js` + `css/packaging.css` (up to 3 thumbnail/title variants in a mock YouTube feed of your Promoted outliers: home, search, up next, mobile; nothing saved) |

`html/index.html` (`/`) only forwards: old one-page links like `/#channel/videos` or `/#ideas` land on the page they now live on, and anything else goes to the Dashboard.

### Shared markup: `html/elements/`

Pages pull the parts they all share with `<!--#include name-->`; the server fills these in when it serves the page (`page_html()` in `server.py`). Edit the sidebar once, in `html/elements/sidebar.html`.

- `head.html`: meta tags, fonts, `base.css` and `components.css`. Anything used by more than one page (links, pills, the progress bar) belongs in `components.css`, never in a page's own CSS. A page's own CSS goes right after it, then `styles.html` (shell, pages, sections, profile, polish).
- `sidebar.html`, `profile-button.html`, `jobrow.html` (the progress bar with Stop), `overlays.html` (chart tooltip, profile menu, toast).
- `scripts-first.html` (`core.js`, `info.js`, `channel/data.js`) and `scripts-last.html` (`profile.js`, `shell.js`).

### How a page draws

`shell.js` (last on every page) reads `<body data-page>`, marks the sidebar, turns the URL hash into `view`, and calls `render()`: the shared job bar, then the page's own `renderPage()`. Ideas defines `renderPage()` in `ideas/cards.js`; every other page draws into `#meView` through `channel/view.js`, where each view registers its builder (`PAGES.deep = deepHTML`).

Shared code:

- `js/core.js`: app state, `PAGES`, formatting helpers, `api()` (calls that return the app state) and `getJSON()` (everything else).
- `js/channel/data.js`: `myChannel` (your channel's data), topics (`FIT_CLUSTERS`, `topicOf`) and the shared maths.
- `js/channel/widgets.js`: the video table and the channel header strip.
- `js/channel/view.js`: draws the open view into `#meView`, and the Channel menu.
- `js/competitors/data.js`: loads competitors, summary numbers, title-word analysis.
- `js/info.js`: the tooltip and the ⓘ icon. Write an explanation as `info("…")` beside its heading instead of printing it on the page.
- `js/charts.js`: every chart (hand-built SVG), including the generic `lineChart` and `barChart`.
- `js/profile.js`: profile menu, theme, YouTube connection check.
- `js/shell.js`: page routing, sidebar, job bar and Stop, polling, toasts, start-up. Always loaded last. Channel data refreshes on page load only when it's over 6 hours old.

Competitors are one group of the Ideas watchlist (Direct by default; switch it on the Competitors page). Their data comes from `/api/competitors` and is cached for 20 hours.

## Main globals

| Name | Holds |
| :--- | :--- |
| `appState` | Ideas data from `/api/state`: cards, channels, keywords, scout job status |
| `myChannel` | Your channel's data from `/api/mychannel` |
| `PAGE`, `view`, `openVideoId` | Which page this is, which view of it is open, and which video on the video page |
| `deepDive` | The open video's launch curves, traffic and recent views |
| `liveSubs` | Public and exact subscriber counts for the Live count view |
| `repack` | Repackaging: logged changes with verdicts, and which videos could be judged now |
| `retention` | The open video's retention curve |
| `firstWeek` | First 7 days for every video: `[engaged views, subs, complete, plain views]` |
| `HOLD` | % still watching at 30 seconds, per video (`hold30(x)`) |
| `competitors`, `openCompetitorId` | Competitor data, and which competitor page is open |
| `youtube` | YouTube connection status (who is signed in) |

## The stats

Everything counts **engaged views** (`ev(x)` in `channel/data.js`). Plain views changed meaning on 24 Aug 2026 (autoplay counts) and run about 2x high on this channel.

- **Score**: engaged views ÷ the median engaged views of your earlier videos (`score_own` in `outlier_lab/my_channel.py`). Videos without engaged views yet are left unscored.
- **CTR benchmark**: 5% OK, 10% great, 15%+ excellent (`ctrLevel`, `ctrScore`). Grades how good a CTR is; Dashboard's Packaging score uses it.
- **CTR bar**: for the diagnosis (re-package, fix the hook…), your own median CTR (`myChannel.ctrBar`). Per-video CTR only covers the days the reach report has files for (`ctrSince()`).
- **Retention bar**: the median retention of your 15 videos closest in length (`x.retBar`, `x.retRel`).
- **Watch minutes per 1,000 impressions**: CTR × AVD minutes × 10 (`watchPer1k`).
- **The chain** (`chainHTML` in `channel/widgets.js`): impressions → CTR → AVD → net subs per 1K engaged views, last 28 days against the 28 before, with the link that fell furthest marked.
- Scout and competitor scores on videos published after 24 Aug 2026 carry a ≈ until 20 Feb 2027, because their baselines mix both view counts.
- Competitor scores and your row on the Competitors pages use the same maths: plain views ÷ the median of that channel's earlier uploads (`of.median_score`; yours is `score_public`). Plain views because that's all public data offers. The scout alone keeps the mean, since its 3×/5×/10× pass bars were set against it.
- Noise band (`NOISE` in `channel/data.js`): a video is only flagged for CTR or retention when it misses your own bar by more than 10% (for CTR, or two standard errors at its impressions if wider). Anything inside the band is "In line".

## Instagram

- The Ideas page's YouTube / Instagram switch sets `platform`; `boardCards()` gives the current platform's cards in one shape, so tabs, filters, sorting and shortcuts are shared.
- **Score**: a reel's views ÷ the median views of up to 30 of the creator's reels posted before it (`score_reels` in `outlier_lab/instagram.py`). The bar is 3× for every creator (`PASS_BAR`). Reels under 3 days old can pass but never count towards a baseline, and a reel with fewer than 10 earlier ones isn't scored.
- Reels only. Carousels have no view counts, and Meta gives no reel length.
- Creators and reels live in their own tables (`ig_accounts`, `ig_reels`), so no YouTube page sees them. Covers are saved in `data/ig-covers/` because Meta's image links expire.

## CSS

Loaded in this order, and later files override earlier ones: `base` → `components` → `ideas` → `shell` → `pages` → `sections` → `profile` → `polish`. Keep `polish.css` last.
