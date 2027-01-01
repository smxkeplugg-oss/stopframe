# SHARED_STATE.md

State of Stopframe for whoever works on it next. Updated every turn.

## What is live

| Thing | Value |
| --- | --- |
| App URL | https://stopframe.pages.dev (Pages project `stopframe`, Direct Upload, production branch `main`) |
| Gallery URL | https://stopframe.pages.dev/gallery (also `/gallery.html`, which redirects to `/gallery`) |
| API URL | https://stopframe-api.smokemixlab.workers.dev (Worker `stopframe-api`, workers.dev subdomain enabled) |
| Database | Cloudflare D1 `stopframe-db`, id `dd8993c5-fd3e-4358-85ab-1bb779e8d074`, binding `DB`, schema in `worker/schema.sql` |
| Account | Cloudflare account `0ffd02ee02c783d91df54ea6b703b74c` (smxkeplugg-oss) |
| GitHub repo | https://github.com/smxkeplugg-oss/stopframe (public) |
| Last verified commit | `264007ee391f9db958f85f5859c4fdc2759df759` |
| Last verified date | 2027-01-01 |
| Pages deployment | id `5b9aa312-e56e-49a0-8dca-87f12a450335` (created 2027-01-01T05:03:38Z, branch `main`) |
| Demo project in gallery | "Live browser check clip", id `f1e30251932747bc`, share link https://stopframe.pages.dev/?p=f1e30251932747bc (4 frames, 6 fps, square) |

Note: the two commits after the verified one only add `README.md` and this file; no site or API code changed after the verified commit.

## How the verified commit maps to what is live

- `public/index.html`, `styles.css`, `app.js`, `gif.js`, `gallery.html`, `gallery.js`, `config.js` → uploaded to Pages as content-addressed assets and wired in the deployment manifest. Served bytes are SHA-256 identical to the files in this repo.
- `worker/worker.js` → deployed as the Worker `stopframe-api` with D1 binding `DB`.
- `functions/api/[[route]].js` → not active on Pages (project is Direct Upload); kept as the entry point if the API is ever moved into Pages Functions.
- Deploying again: re-upload changed assets to Pages with `CLOUDFLARE_UPLOAD_PAGES_ASSETS` (raw text, `base64: false`) and create a deployment with a manifest mapping `/path` → asset hash; deploy the Worker script and confirm the `DB` binding and worker settings after upload. GitHub pushes do **not** trigger a Pages deploy (Git integration not connected).

## Live checks performed

Against https://stopframe.pages.dev on 2027-01-01 at the verified commit:

1. **HTTP 200 + content match:** `/`, `/styles.css`, `/app.js`, `/gif.js`, `/gallery.js`, `/config.js`, `/gallery` (via `/gallery.html` redirect) all 200; SHA-256 equals local repo files. API `/health` 200, `/api/stats` 200. Worker CORS preflight `OPTIONS /api/projects` returns 204 with `Access-Control-Allow-Origin: https://stopframe.pages.dev`.
2. **Browser run (headless Chromium, viewport 390×844, 64/64 checks passed):**
   - layout: `scrollWidth` ≤ 390 on studio and gallery, tap targets ≥ 48 px, body font ≥ 17 px, footer text exactly "Built by Smoke Mix Lab. smokemixlab.org";
   - loaded 4 test images (colour frames with shapes and digits), set fps 6, reordered with → and ←, duplicated and deleted a frame, selected frames, moved the onion slider, toggled the grid, played and stopped the loop preview with the frame counter animating;
   - downloaded and checked: WebM 1080×1080 VP9 4 frames, WebM 1080×1920 VP9 4 frames (ffprobe), GIF 540×540 4 frames (ffprobe + ffmpeg with no LZW errors + second decoder confirming frame colours red/teal/yellow/purple in order), zip with `frame-001..004.jpg` passing `unzip -t` and JPEG probe;
   - saved project "Live browser check clip" → 201-style new project + share link `https://stopframe.pages.dev/?p=f1e30251932747bc`; saved again → deduplicated, same link, note mentions content hash; opened the share link in a fresh page → 4 frames, name, fps 6, "Loaded …" notice; gallery listed it and showed live counters, no horizontal scroll, exact footer;
   - camera flow with Chromium's fake capture device: live view started, 3 frames captured, onion ghost shown over the live view at the slider opacity, ghost hid when toggled off; no-camera context showed the fallback hint and highlighted Photos.
3. **API checks:** POST project → 201; identical repeat POST → 200 `deduplicated: true` with the same id; GET `/api/projects` lists it; GET `/api/projects/:id` rebuilds frames and increments view counter; DELETE not supported (405/404 paths not exposed).
4. **Data cleanup:** three test projects created during development (local and live test runs) were removed from D1; one demo project remains so the gallery is not empty. Counters are cumulative and include test traffic: `projects_saved` 4, `frames_stored` 13, `saves_duplicate` 6, `project_views` 8, `gallery_views` 5; table totals `projects` 1, `frames` 4.

Not tested here: a real phone camera and real iOS Safari / Android Chrome / Firefox; only headless Chromium with a fake capture device and desktop-sized viewports other than 390×844 were used.

## Open bugs and unfinished things

1. **Touch drag reorder:** drag and drop of frame cards uses HTML5 drag events, which phones do not fire for touch. On touch screens use the ← → buttons; the strip hint says so ("With a mouse you can also drag frames").
2. **Nothing is persisted locally:** frames exist only in page memory. Reloading or closing before Save loses the clip (a `beforeunload` warning appears when there are unsaved frames). There is no IndexedDB/localStorage draft.
3. **Saved frames are downscaled:** uploads go to the API at max 512 px side, JPEG 0.72, and the share link rebuilds from those, so a reopened project is lower resolution than the working frames (720 px max side in the browser). Exporting a reopened project therefore starts from the smaller stored frames.
4. **GIF quality and limits:** one shared 256-colour palette for the whole clip (no per-frame palette, no dithering), GIF capped at 540 px on the long side; no transparency. Encoding large clips (60 frames) is slow on low-end phones.
5. **WebM timing:** recorded with `MediaRecorder` from a canvas; Chrome's timestamping makes the recorded frame timing approximate (the 6 fps test clip probes as `71/12` avg_frame_rate on the 1080×1920 run, exact `6/1` on the 1080×1080 run). Frame rate of the exported file may drift slightly from the chosen fps. Safari cannot record WebM from a canvas; the app says so and GIF/zip/save still work. Firefox export untested.
6. **Camera:** frames are captured at the video's native proportions and later cover-cropped to the chosen square/vertical export; the live stage is always a square (or 9:16 when Vertical is chosen) so the live preview crop may differ slightly from what the camera sensor produces. No torch, focus, zoom, exposure or countdown. Camera flip button exists but was not exercised with two real cameras (fake device only).
7. **Public API has no accounts, moderation, rate limiting or delete endpoint:** anyone can save projects, gallery lists the latest 24, and removal of abusive content requires deleting rows in D1 by hand (`frames` then `projects`). There is no per-project view counter.
8. **Counters are global and include test activity** (see numbers above); the gallery labels them "Live counters from the Stopframe database".
9. **Extra Cloudflare Worker `stopframe-ping`** exists in the account from early setup; unused and safe to delete.
10. **Local test tooling is not in the repo:** browser test scripts, Playwright libs and fonts live in the gitignored `.tools/` folder of the cloud workspace; re-create or commit a test harness if you want it reproducible.
11. **Gallery/landing copy:** footer link `smokemixlab.org` opens in the same tab (`rel="noopener"` only); no analytics or SEO extras exist beyond title/description meta tags.

## NEXT UP

- Touch reorder: pointer-event drag (or long-press move) for frame cards on phones.
- Local draft persistence (IndexedDB) so a reload keeps frames, plus explicit "New clip" / "Delete project" buttons with a per-project edit token.
- Per-frame GIF palettes or dithering; optional GIF size choice; progress bar with cancel for GIF and WebM.
- More exact WebM timing (WebCodecs or fixed-duration muxing); test on Safari and Firefox and document results.
- Optional camera controls (torch, focus tap) and capturing the raw camera aspect into the stage.
- Rate limiting / Turnstile on `POST /api/projects`, a report/delete path, and per-project view counts.
- Connect GitHub to the Pages project (or switch to Pages Functions with `functions/api/[[route]].js`) so a push deploys the frontend.
- Remove the unused `stopframe-ping` worker and clean test-inflated counters if a clean gallery is wanted.
