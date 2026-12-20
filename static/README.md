# Outlier Lab front end

No build step: `index.html` loads plain CSS and JS files in a fixed order. The JS files share one global scope, so a function in one file can be called from any file loaded after it.

## Where things live

| Page (URL) | Builds the page | Also uses |
| :--- | :--- | :--- |
| Overview (`#dash`) | `js/pages/overview.js` | health score, "Do this next" |
| Videos (`#videos`) | `js/pages/videos.js` | |
| One video (`#video/<id>`) | `js/pages/video.js` | verdict, comparisons, retention loading |
| Audience (`#audience`) | `js/pages/audience.js` | |
| Ideas (`#ideas`) | `js/ideas/*.js` | the outlier scout |

Shared code:

- `js/core.js`: app state, formatting helpers, `api()`.
- `js/channel/data.js`: `myChannel` (your channel's data) and the shared maths.
- `js/channel/widgets.js`: the video table and the channel header strip.
- `js/channel/view.js`: picks which channel page to draw and handles its buttons.
- `js/charts.js`: every chart (hand-built SVG).
- `js/profile.js`: profile menu, theme, YouTube connection check.
- `js/main.js`: routing and start-up. Always loaded last.

## Main globals

| Name | Holds |
| :--- | :--- |
| `appState` | Ideas data from `/api/state`: cards, channels, keywords, scout job status |
| `myChannel` | Your channel's data from `/api/mychannel` |
| `view`, `openVideoId` | Which page is open, and which video on the video page |
| `deepDive` | The open video's launch curves, traffic and recent views |
| `retention` | The open video's retention curve |
| `youtube` | YouTube connection status (who is signed in) |

## CSS

Loaded in this order, and later files override earlier ones: `base` → `components` → `ideas` → `shell` → `pages` → `profile` → `polish`. Keep `polish.css` last.
