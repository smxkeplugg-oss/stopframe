# Stopframe

A free, phone-first stop-motion studio that runs in the browser. Point a phone camera (or pick photos), capture frame by frame with onion skinning, set the frame rate, reorder, duplicate or delete frames, preview the loop, and export a WebM video, an animated GIF or a zip of frames. No account and nothing to install.

- **Live app:** https://stopframe.pages.dev
- **Public gallery:** https://stopframe.pages.dev/gallery
- **API:** https://stopframe-api.smokemixlab.workers.dev (`/health`, `/api/stats`, `/api/projects`, `/api/projects/:id`)
- **Repo:** https://github.com/smxkeplugg-oss/stopframe
- **Live verified at commit:** `264007ee391f9db958f85f5859c4fdc2759df759` (all site files in `public/` and `worker/worker.js` match the live site and the API deployed from this commit; only this documentation was committed after it)

## What is in the app

**Studio** (`/`, `public/index.html`)

- Camera capture with `getUserMedia`: live view, ghost onion skin of the last captured frame with an opacity slider (0–100%), onion on/off, composition grid on/off, switch-camera button.
- Graceful fallback: when the camera is missing, blocked or busy, the page explains what happened and highlights the Photos button.
- Photos button: adds JPEG, PNG or WebP files as frames, in order.
- Frame strip: thumbnails in order, tap a frame to view it, move left/right buttons, Copy (duplicate) and Delete; drag and drop with a mouse. Hard limit of 60 frames.
- Playback: 1–24 fps slider, loop preview on/off, Play/Stop, animated frame counter ("Frame 3 of 6").
- Export in the browser:
  - WebM video at 1080×1080 (Square) or 1080×1920 (Vertical), chosen in the app, recorded with `MediaRecorder` from a canvas.
  - Animated GIF, 540 px on the long side, endless loop, encoded by the bundled `public/gif.js` (no third-party code).
  - Zip of every frame as JPEG, in order (small built-in store-only zip writer).
- Save and share: project name, Save project button, share link with a Copy button.
- Landing section (`#about`) in the same page explaining Stopframe in plain words, with steps, what you get, privacy and browser support.
- Footer: "Built by Smoke Mix Lab. smokemixlab.org".

**Gallery** (`/gallery`, `public/gallery.html`)

- Public list of the latest saved projects (up to 24) with the first frame as the cover, frame count, fps, shape and save date.
- Each card opens the project in the studio from its stored frames.
- Live counters from the database: projects stored, frames stored, share link opens, duplicate saves skipped.

**Phone-first rules**

- Works at 390 px with no sideways scroll (`html` font size 17 px, body text 1 rem = 17 px or larger).
- Interactive controls are at least 48 px tall.
- The only footer line is the required Smoke Mix Lab line.

## Architecture

```
Browser (phone or desktop)
  ├─ public/index.html, styles.css, app.js, gif.js, config.js   static, Cloudflare Pages project "stopframe"
  └─ public/gallery.html, gallery.js                            static, Cloudflare Pages project "stopframe"
        │  fetch (CORS)
        ▼
Cloudflare Worker "stopframe-api"  (worker/worker.js)
  └─ D1 database "stopframe-db"  (worker/schema.sql: projects, frames, counters)
```

- **Frontend hosting:** Cloudflare Pages project `stopframe` (Direct Upload), live at https://stopframe.pages.dev. Assets were uploaded as content-addressed files; each file key is the first 32 hex characters of `BLAKE3(base64(file bytes) + file extension)`.
- **Backend:** Cloudflare Worker `stopframe-api` with a D1 binding named `DB` (database `stopframe-db`). The same handler is also in `functions/api/[[route]].js` as a Pages Functions entry point for a future switch; the Pages project is Direct Upload, so the live API is the Worker. `public/config.js` holds the API base URL.
- **Why a Worker:** with Direct Upload, Pages Git integration is not connected. Deploys of the frontend are done by uploading assets and creating a deployment; the Worker is deployed separately.

### Data model

| Table | Columns |
| --- | --- |
| `projects` | `id` (16 hex), `content_hash` (UNIQUE), `name`, `fps`, `frame_count`, `width`, `height`, `settings` (JSON: onion, onionOn, grid, loop, aspect), `created_at` |
| `frames` | `project_id`, `idx`, `data_url` (data URL, JPEG/PNG/WebP only) |
| `counters` | `name`, `value` |

### API

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | Service name and endpoint list |
| GET | `/api/stats` | Project and frame totals plus usage counters |
| GET | `/api/projects` | Latest 24 projects with cover frame and stats; increments `gallery_views` |
| POST | `/api/projects` | Save a project `{name, fps, width, height, settings, frames[]}`. Returns `201` with the new project, or `200` with `deduplicated: true` and the existing project when the content hash already exists; increments `projects_saved`, `frames_stored` or `saves_duplicate` |
| GET | `/api/projects/:id` | Project metadata and all stored frames in order; increments `project_views` |

- **Content hash:** SHA-256 over name, fps, width, height, cleaned settings and the SHA-256 of every ordered frame data URL. A UNIQUE constraint on `projects.content_hash` plus `ON CONFLICT DO NOTHING` guarantees identical content is never stored twice, even under concurrent requests.
- **Validation:** name required (max 80 chars), fps whole number 1–24, 1–60 frames, each frame a JPEG/PNG/WebP data URL up to 400,000 chars, 8,000,000 chars total per project. CORS allows `https://stopframe.pages.dev`, preview subdomains of `stopframe.pages.dev` and local dev servers on ports 3000 and 8000.
- **Share links:** `https://stopframe.pages.dev/?p=<id>`; the studio fetches the stored frames and settings and rebuilds the project in a new session.

## Repo layout

```
public/            static frontend (index.html, styles.css, app.js, gif.js, gallery.html, gallery.js, config.js)
worker/worker.js   Cloudflare Worker API (D1)
worker/schema.sql  D1 schema
functions/api/[[route]].js   Pages Functions entry that re-exports the Worker handler
.gitignore         ignores .tools/, node_modules/, logs
README.md          this file
SHARED_STATE.md    live state, verification, open bugs, next up
```

## Privacy and limits

- Frames and photos stay in the browser until **Save project** is pressed. Saved projects are public: anyone with the link can open them, and they appear in the gallery. The landing section says this too.
- Frames uploaded on save are downscaled to at most 512 px on the long side (JPEG quality 0.72). Working frames in the browser are kept at up to 720 px on the long side.
- A project holds at most 60 frames.
- There are no accounts, no edit or delete endpoint and no rate limiting yet. Removing a project means deleting its rows in D1 by hand (ids are in the gallery/share links).

## Verification

Last live check: all site files served HTTP 200 with SHA-256 identical to this repo at commit `264007ee391f9db958f85f5859c4fdc2759df759`; a headless Chromium run at 390×844 against https://stopframe.pages.dev passed 64 checks, including:

- layout at 390 px (no sideways scroll), tap targets ≥ 48 px, footer line exact;
- picking 4 test images, reordering with arrows, duplicating, deleting, selecting, onion amount, grid toggle, play/stop loop, fps 1–24;
- real downloads: WebM 1080×1080 (VP9, 4 frames) and 1080×1920 verified with ffprobe, animated GIF 540×540 (4 frames, decoded cleanly by ffmpeg and a second decoder, frame colours in the right order), zip with 4 ordered JPEG frames passing `unzip -t`;
- save → new project + share link, second save of identical content → deduplicated (same id, hash note), share link reopening the project from stored frames, gallery listing it with live counters;
- camera flow with a fake capture device (live view, 3 captured frames, onion ghost visible and tied to the slider, hides when toggled off) and the no-camera fallback message.

Details, limits and open items are in [SHARED_STATE.md](SHARED_STATE.md).
