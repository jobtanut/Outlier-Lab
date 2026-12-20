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
| `firstWeek` | First-7-days views and subs for every video |
| `competitors`, `openCompetitorId` | Competitor data, and which competitor page is open |
| `youtube` | YouTube connection status (who is signed in) |

## CSS

Loaded in this order, and later files override earlier ones: `base` → `components` → `ideas` → `shell` → `pages` → `sections` → `profile` → `polish`. Keep `polish.css` last.
