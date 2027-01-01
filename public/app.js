import { makeGif } from './gif.js';

const API = (window.STOPFRAME_API || '').replace(/\/+$/, '');
const MAX_FRAMES = 60;
const STORED_MAX_SIDE = 720;
const UPLOAD_MAX_SIDE = 512;
const GIF_MAX_SIDE = 540;
const OUT_SIZES = { '1:1': [1080, 1080], '9:16': [1080, 1920] };

const $ = (id) => document.getElementById(id);

const els = {
  stage: $('stage'),
  camera: $('camera'),
  onion: $('onion'),
  still: $('still'),
  playCanvas: $('playCanvas'),
  grid: $('grid'),
  stageEmpty: $('stageEmpty'),
  liveTag: $('liveTag'),
  stillTag: $('stillTag'),
  btnFlip: $('btnFlip'),
  flash: $('flash'),
  btnPick: $('btnPick'),
  btnShoot: $('btnShoot'),
  btnCamera: $('btnCamera'),
  btnCameraLabel: $('btnCameraLabel'),
  fileInput: $('fileInput'),
  cameraHint: $('cameraHint'),
  onionOn: $('onionOn'),
  onionRange: $('onionRange'),
  onionOut: $('onionOut'),
  gridOn: $('gridOn'),
  frameCounter: $('frameCounter'),
  fpsRange: $('fpsRange'),
  fpsOut: $('fpsOut'),
  loopOn: $('loopOn'),
  btnPlay: $('btnPlay'),
  frameCount: $('frameCount'),
  stripHint: $('stripHint'),
  frameStrip: $('frameStrip'),
  stripEmpty: $('stripEmpty'),
  projectName: $('projectName'),
  btnSave: $('btnSave'),
  saveStatus: $('saveStatus'),
  shareBox: $('shareBox'),
  shareLink: $('shareLink'),
  btnCopy: $('btnCopy'),
  shareNote: $('shareNote'),
  aspectField: $('aspectField'),
  btnWebm: $('btnWebm'),
  btnGif: $('btnGif'),
  btnZip: $('btnZip'),
  exportStatus: $('exportStatus'),
  appNotice: $('appNotice'),
  srStatus: $('srStatus'),
};

const state = {
  frames: [],
  nextId: 1,
  fps: 8,
  loop: true,
  onion: 0.45,
  onionOn: true,
  grid: true,
  aspect: '1:1',
  selected: -1,
  facing: 'environment',
  cameraOn: false,
  stream: null,
  playing: false,
  saving: false,
  exporting: false,
  dirty: false,
};

let playState = null;
let dragId = null;

/* ---------- small helpers ---------- */

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clampNum(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clampInt(value, min, max, fallback) {
  return Math.round(clampNum(value, min, max, fallback));
}

function announce(text) {
  if (els.srStatus) els.srStatus.textContent = text;
}

function setHint(text, kind) {
  els.cameraHint.textContent = text;
  els.cameraHint.className = 'hint' + (kind ? ' ' + kind : '');
}

function setSaveStatus(text, kind) {
  els.saveStatus.textContent = text;
  els.saveStatus.className = 'hint' + (kind ? ' ' + kind : '');
}

function setExportStatus(text, kind) {
  els.exportStatus.textContent = text;
  els.exportStatus.className = 'hint' + (kind ? ' ' + kind : '');
}

function showNotice(text, kind) {
  els.appNotice.hidden = false;
  els.appNotice.textContent = text;
  els.appNotice.className = 'notice' + (kind ? ' ' + kind : '');
}

function slugify(name) {
  const slug = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || 'animation';
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('A frame image could not be loaded.'));
    img.src = src;
  });
}

async function shrinkDataUrl(dataUrl, maxSide, quality) {
  const img = await loadImage(dataUrl);
  const longSide = Math.max(img.naturalWidth, img.naturalHeight) || 1;
  const scale = Math.min(1, maxSide / longSide);
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

function drawCover(ctx, img, W, H) {
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  const imageRatio = iw / ih;
  const canvasRatio = W / H;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (imageRatio > canvasRatio) {
    sw = ih * canvasRatio;
    sx = (iw - sw) / 2;
  } else {
    sh = iw / canvasRatio;
    sy = (ih - sh) / 2;
  }
  ctx.fillStyle = '#0a0908';
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/* ---------- rendering ---------- */

function updateCounter(current, total) {
  const n = state.frames.length;
  if (!n) {
    els.frameCounter.textContent = 'Frame 0 of 0';
    return;
  }
  if (typeof current === 'number') {
    els.frameCounter.textContent = `Frame ${current} of ${total}`;
    return;
  }
  const shown = state.selected >= 0 ? state.selected + 1 : n;
  els.frameCounter.textContent = `Frame ${shown} of ${n}`;
}

function updateStage() {
  const n = state.frames.length;
  const hasFrames = n > 0;

  els.grid.hidden = !state.grid;

  if (state.playing) {
    els.playCanvas.hidden = false;
    els.camera.style.visibility = 'hidden';
    els.onion.hidden = true;
    els.still.hidden = true;
    els.stageEmpty.hidden = true;
    els.liveTag.hidden = true;
    els.stillTag.hidden = true;
    els.btnFlip.hidden = true;
    return;
  }

  els.playCanvas.hidden = true;
  els.camera.style.visibility = state.cameraOn ? 'visible' : 'hidden';
  els.btnFlip.hidden = !state.cameraOn || state.selected >= 0;

  const showStill = hasFrames && (!state.cameraOn || state.selected >= 0);
  if (showStill) {
    const i = state.selected >= 0 && state.selected < n ? state.selected : n - 1;
    const frame = state.frames[i];
    if (els.still.dataset.fid !== frame.id) {
      els.still.src = frame.dataUrl;
      els.still.dataset.fid = frame.id;
    }
    els.still.hidden = false;
    els.onion.hidden = true;
    els.stageEmpty.hidden = true;
    els.liveTag.hidden = true;
    els.stillTag.hidden = false;
    els.stillTag.textContent = `Frame ${i + 1} of ${n}`;
    return;
  }

  els.still.hidden = true;
  els.stillTag.hidden = true;
  els.stageEmpty.hidden = state.cameraOn;
  els.liveTag.hidden = !state.cameraOn;

  const showOnion = state.cameraOn && state.onionOn && state.onion > 0 && hasFrames;
  els.onion.hidden = !showOnion;
  if (showOnion) {
    const last = state.frames[n - 1];
    if (els.onion.dataset.fid !== last.id) {
      els.onion.src = last.dataUrl;
      els.onion.dataset.fid = last.id;
    }
    els.onion.style.opacity = String(state.onion);
  }
}

function syncUI() {
  const n = state.frames.length;
  els.fpsOut.textContent = `${state.fps} fps`;
  els.onionOut.textContent = `${Math.round(state.onion * 100)}%`;
  els.frameCount.textContent = `${n} / ${MAX_FRAMES}`;

  const busy = state.exporting || state.saving;
  els.btnShoot.disabled = !state.cameraOn || state.playing || busy || n >= MAX_FRAMES;
  els.btnPlay.disabled = n === 0 || busy;
  els.btnSave.disabled = n === 0 || busy;
  els.btnWebm.disabled = n === 0 || busy;
  els.btnGif.disabled = n === 0 || busy;
  els.btnZip.disabled = n === 0 || busy;
  els.btnCamera.disabled = busy;
  els.btnPick.disabled = busy;
  els.btnCameraLabel.textContent = state.cameraOn ? 'Stop' : 'Camera';
  els.btnCamera.setAttribute('aria-pressed', state.cameraOn ? 'true' : 'false');

  updateCounter();
  updateStage();
}

function renderStrip() {
  els.frameStrip.textContent = '';
  state.frames.forEach((frame, i) => {
    const li = document.createElement('li');
    li.className = 'frame-card' + (state.selected === i ? ' selected' : '');
    li.draggable = true;
    li.dataset.id = String(frame.id);

    const thumb = document.createElement('button');
    thumb.type = 'button';
    thumb.className = 'thumb';
    thumb.dataset.act = 'select';
    thumb.setAttribute('aria-label', `View frame ${i + 1} of ${state.frames.length}`);
    thumb.setAttribute('aria-pressed', state.selected === i ? 'true' : 'false');

    const img = document.createElement('img');
    img.src = frame.dataUrl;
    img.alt = '';
    img.draggable = false;

    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = String(i + 1);

    thumb.append(img, num);

    const acts = document.createElement('div');
    acts.className = 'frame-actions';
    const mk = (act, glyph, label, cls) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.act = act;
      if (cls) b.className = cls;
      b.setAttribute('aria-label', `${label} frame ${i + 1}`);
      b.title = label;
      b.textContent = glyph;
      return b;
    };
    const left = mk('left', '←', 'Move left');
    const right = mk('right', '→', 'Move right');
    if (i === 0) left.disabled = true;
    if (i === state.frames.length - 1) right.disabled = true;
    acts.append(left, right, mk('dup', 'Copy', 'Duplicate', 'copy'), mk('del', '✕', 'Delete', 'del'));

    li.append(thumb, acts);
    els.frameStrip.append(li);
  });

  els.frameStrip.hidden = state.frames.length === 0;
  els.stripEmpty.hidden = state.frames.length > 0;
  els.stripHint.hidden = state.frames.length === 0;
}

function renderAll() {
  renderStrip();
  syncUI();
}

/* ---------- frame edits ---------- */

function addFrame(dataUrl, w, h) {
  if (state.frames.length >= MAX_FRAMES) {
    setHint(`Frame limit reached: a project holds up to ${MAX_FRAMES} frames.`, 'error');
    return false;
  }
  state.frames.push({ id: state.nextId++, dataUrl, w, h });
  state.selected = -1;
  state.dirty = true;
  return true;
}

function moveFrame(from, to) {
  if (from === to || to < 0 || to >= state.frames.length) return;
  const moved = state.frames[from];
  state.frames.splice(from, 1);
  state.frames.splice(to, 0, moved);
  if (state.selected === from) state.selected = to;
  else if (state.selected > from && state.selected <= to) state.selected -= 1;
  else if (state.selected < from && state.selected >= to) state.selected += 1;
  state.dirty = true;
  renderAll();
  announce(`Moved to position ${to + 1} of ${state.frames.length}.`);
}

function duplicateFrame(index) {
  if (state.frames.length >= MAX_FRAMES) {
    setHint(`Frame limit reached: a project holds up to ${MAX_FRAMES} frames.`, 'error');
    return;
  }
  const src = state.frames[index];
  const copy = { id: state.nextId++, dataUrl: src.dataUrl, w: src.w, h: src.h };
  state.frames.splice(index + 1, 0, copy);
  state.selected = index + 1;
  state.dirty = true;
  renderAll();
  announce(`Duplicated frame ${index + 1}.`);
}

function deleteFrame(index) {
  if (index < 0 || index >= state.frames.length) return;
  state.frames.splice(index, 1);
  if (state.selected === index) state.selected = -1;
  else if (state.selected > index) state.selected -= 1;
  state.dirty = true;
  renderAll();
  announce(`Deleted frame ${index + 1}. ${state.frames.length} ${state.frames.length === 1 ? 'frame remains' : 'frames remain'}.`);
}

function selectFrame(index) {
  if (state.playing) return;
  state.selected = state.selected === index ? -1 : index;
  renderStrip();
  syncUI();
  if (state.selected >= 0) {
    updateCounter(state.selected + 1, state.frames.length);
    announce(`Viewing frame ${state.selected + 1} of ${state.frames.length}.`);
  }
}

/* ---------- camera ---------- */

function stopCameraTracks() {
  if (state.stream) {
    state.stream.getTracks().forEach((track) => track.stop());
    state.stream = null;
  }
  els.camera.srcObject = null;
  state.cameraOn = false;
}

async function toggleCamera() {
  if (state.cameraOn) {
    stopCameraTracks();
    setHint('Camera stopped. Tap Camera to start it again, or use Photos.');
    syncUI();
    return;
  }
  await startCamera();
}

async function startCamera() {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    cameraFailed('This browser does not give Stopframe access to a camera. Use Photos to add image files instead.');
    return;
  }
  els.btnCamera.disabled = true;
  setHint('Starting camera… Tap Allow if your browser asks for camera access.');
  try {
    stopCameraTracks();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: state.facing,
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    });
    state.stream = stream;
    state.cameraOn = true;
    state.selected = -1;
    els.camera.srcObject = stream;
    try {
      await els.camera.play();
    } catch (playError) {
      /* autoplay may wait for a frame; capture checks videoWidth */
    }
    els.btnPick.classList.remove('needs-attention');
    setHint('Camera is on. Tap the shutter to capture. The last frame stays over the view as a ghost.');
    announce('Camera started.');
  } catch (error) {
    stopCameraTracks();
    const name = error && error.name;
    let message;
    if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
      message = 'Camera access is blocked. Allow camera access in your browser, then tap Camera again. You can also use Photos.';
    } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
      message = 'No camera was found on this device. Use Photos to add image files instead.';
    } else if (name === 'NotReadableError' || name === 'TrackStartError') {
      message = 'The camera is busy in another app. Close that app and tap Camera again. You can also use Photos.';
    } else {
      message = 'The camera could not start. Use Photos to add image files instead.';
    }
    cameraFailed(message);
  } finally {
    els.btnCamera.disabled = state.saving || state.exporting;
    renderAll();
  }
}

function cameraFailed(message) {
  state.cameraOn = false;
  els.btnPick.classList.add('needs-attention');
  setHint(message, 'error');
  announce(message);
}

async function flipCamera() {
  if (!state.cameraOn) return;
  state.facing = state.facing === 'environment' ? 'user' : 'environment';
  stopCameraTracks();
  await startCamera();
}

function flashStage() {
  els.flash.classList.remove('go');
  void els.flash.offsetWidth;
  els.flash.classList.add('go');
}

function captureFrame() {
  if (!state.cameraOn || state.playing || state.exporting || state.saving) return;
  if (state.frames.length >= MAX_FRAMES) {
    setHint(`Frame limit reached: a project holds up to ${MAX_FRAMES} frames.`, 'error');
    return;
  }
  const video = els.camera;
  if (!video.videoWidth || !video.videoHeight) {
    setHint('The camera is not ready yet. Wait a moment, then tap the shutter again.');
    return;
  }
  const longSide = Math.max(video.videoWidth, video.videoHeight);
  const scale = Math.min(1, STORED_MAX_SIDE / longSide);
  const w = Math.max(1, Math.round(video.videoWidth * scale));
  const h = Math.max(1, Math.round(video.videoHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0, w, h);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.82);

  if (addFrame(dataUrl, w, h)) {
    renderAll();
    flashStage();
    if (typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(8);
      } catch (error) {
        /* ignore */
      }
    }
    setHint(`Frame ${state.frames.length} captured. Move your subject, then tap the shutter again.`);
    announce(`Captured frame ${state.frames.length}.`);
  }
}

async function addPhotoFiles(fileList) {
  const files = Array.from(fileList || []).filter((file) => file.type.startsWith('image/'));
  if (!files.length) {
    setHint('No image files were picked. Try again with JPEG, PNG or WebP photos.', 'error');
    return;
  }
  let added = 0;
  let skipped = 0;
  for (const file of files) {
    if (state.frames.length >= MAX_FRAMES) {
      skipped += 1;
      continue;
    }
    const url = URL.createObjectURL(file);
    try {
      const dataUrl = await shrinkDataUrl(url, STORED_MAX_SIDE, 0.82);
      if (addFrame(dataUrl, 0, 0)) added += 1;
      else skipped += 1;
    } catch (error) {
      skipped += 1;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  els.btnPick.classList.remove('needs-attention');
  renderAll();
  if (added > 0) {
    setHint(`Added ${added} ${added === 1 ? 'frame' : 'frames'}. Total: ${state.frames.length} of ${MAX_FRAMES}.${skipped ? ` ${skipped} ${skipped === 1 ? 'file was' : 'files were'} skipped.` : ''}`);
    announce(`Added ${added} ${added === 1 ? 'frame' : 'frames'}.`);
  } else {
    setHint(`No frames were added. The project already holds ${MAX_FRAMES} frames, or the files could not be read.`, 'error');
  }
}

/* ---------- playback ---------- */

function updatePlayButton() {
  els.btnPlay.textContent = state.playing ? '■ Stop' : '▶ Play loop';
}

function stopPlayback() {
  if (playState) {
    cancelAnimationFrame(playState.raf);
    playState = null;
  }
  if (!state.playing) return;
  state.playing = false;
  updatePlayButton();
  syncUI();
}

async function togglePlayback() {
  if (state.playing) {
    stopPlayback();
    return;
  }
  if (state.exporting || state.saving || state.frames.length === 0) return;

  state.playing = true;
  state.selected = -1;
  const vertical = state.aspect === '9:16';
  els.playCanvas.width = vertical ? 405 : 540;
  els.playCanvas.height = vertical ? 720 : 540;
  updatePlayButton();
  renderStrip();
  syncUI();

  let images;
  try {
    images = await Promise.all(state.frames.map((frame) => loadImage(frame.dataUrl)));
  } catch (error) {
    stopPlayback();
    setHint('The loop preview could not load the frames. Try again.', 'error');
    return;
  }
  if (!state.playing) return;

  const ctx = els.playCanvas.getContext('2d', { alpha: false });
  const W = els.playCanvas.width;
  const H = els.playCanvas.height;
  const frameMs = 1000 / state.fps;
  playState = { ctx, images, raf: 0, start: null, W, H };

  const step = (now) => {
    if (!state.playing || !playState) return;
    if (playState.start === null) playState.start = now;
    let index = Math.floor((now - playState.start) / frameMs);
    if (index >= images.length) {
      if (state.loop) {
        index = index % images.length;
      } else {
        drawCover(ctx, images[images.length - 1], W, H);
        updateCounter(images.length, images.length);
        stopPlayback();
        return;
      }
    }
    drawCover(ctx, images[index], W, H);
    updateCounter(index + 1, images.length);
    playState.raf = requestAnimationFrame(step);
  };
  playState.raf = requestAnimationFrame(step);
}

/* ---------- shared projects ---------- */

function setAspectRadios(value) {
  els.aspectField.querySelectorAll('input[name="aspect"]').forEach((input) => {
    input.checked = input.value === value;
  });
}

function applyProject(project, frameUrls) {
  stopCameraTracks();
  stopPlayback();
  state.playing = false;
  updatePlayButton();

  state.frames = [];
  for (const url of frameUrls) {
    if (typeof url === 'string' && url.startsWith('data:image/')) {
      state.frames.push({ id: state.nextId++, dataUrl: url, w: project.width || 0, h: project.height || 0 });
    }
  }
  const settings = project.settings || {};
  state.fps = clampInt(project.fps, 1, 24, 8);
  state.onionOn = settings.onionOn !== false;
  state.onion = clampNum(Number(settings.onion) / 100, 0, 1, 0.45);
  state.grid = settings.grid !== false;
  state.loop = settings.loop !== false;
  state.aspect = settings.aspect === '9:16' ? '9:16' : '1:1';
  state.selected = -1;
  state.dirty = false;

  els.projectName.value = project.name || '';
  els.fpsRange.value = String(state.fps);
  els.onionRange.value = String(Math.round(state.onion * 100));
  els.onionOn.checked = state.onionOn;
  els.gridOn.checked = state.grid;
  els.loopOn.checked = state.loop;
  setAspectRadios(state.aspect);
  els.stage.classList.toggle('vertical', state.aspect === '9:16');
  els.shareBox.hidden = true;
  renderAll();
}

async function loadShared(id) {
  if (!API) {
    showNotice('The Stopframe service address is missing, so the shared project could not load.', 'error');
    return;
  }
  showNotice('Loading shared project…');
  try {
    const res = await fetch(`${API}/api/projects/${encodeURIComponent(id)}`, { headers: { Accept: 'application/json' } });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.project || !Array.isArray(data.frames)) {
      throw new Error((data && data.error) || `Status ${res.status}`);
    }
    applyProject(data.project, data.frames);
    const n = state.frames.length;
    showNotice(`Loaded “${data.project.name}” (${n} ${n === 1 ? 'frame' : 'frames'}, ${data.project.fps} fps) from its stored frames. Play it, edit it, or export it.`, 'ok');
    setSaveStatus('Shared project loaded. Save it to get a new link with your changes.', 'ok');
    els.shareLink.value = `${location.origin}${location.pathname}?p=${encodeURIComponent(data.project.id)}`;
    els.shareBox.hidden = false;
    els.shareNote.textContent = 'This is the shared project link.';
  } catch (error) {
    applyProject({ name: '', fps: 8, width: 0, height: 0, settings: {} }, []);
    showNotice('That share link did not load. The project may not exist. You can still start a new clip below.', 'error');
  }
}

/* ---------- save ---------- */

async function saveProject() {
  if (state.saving || state.exporting) return;
  if (state.frames.length === 0) {
    setSaveStatus('Add at least one frame before saving.', 'error');
    return;
  }
  if (!API) {
    setSaveStatus('The Stopframe service address is missing. Check config.js.', 'error');
    return;
  }
  state.saving = true;
  els.btnSave.textContent = 'Saving…';
  els.shareBox.hidden = true;
  syncUI();
  setSaveStatus('Packing frames and saving to the Stopframe database…');
  try {
    const uploadFrames = [];
    for (let i = 0; i < state.frames.length; i++) {
      setSaveStatus(`Preparing frame ${i + 1} of ${state.frames.length}…`);
      uploadFrames.push(await shrinkDataUrl(state.frames[i].dataUrl, UPLOAD_MAX_SIDE, 0.72));
      if (i % 4 === 3) await sleep(0);
    }
    setSaveStatus('Saving project…');
    const name = (els.projectName.value.trim() || 'Untitled project').slice(0, 80);
    els.projectName.value = name;
    const first = state.frames[0];
    const body = {
      name,
      fps: state.fps,
      width: first.w || 0,
      height: first.h || 0,
      settings: {
        onion: Math.round(state.onion * 100),
        onionOn: state.onionOn,
        grid: state.grid,
        loop: state.loop,
        aspect: state.aspect,
      },
      frames: uploadFrames,
    };
    const res = await fetch(`${API}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.project) {
      throw new Error((data && data.error) || `The service answered with status ${res.status}.`);
    }
    const link = location.protocol.startsWith('http')
      ? `${location.origin}${location.pathname}?p=${encodeURIComponent(data.project.id)}`
      : data.shareUrl;
    els.shareLink.value = link;
    els.shareBox.hidden = false;
    els.shareNote.textContent = data.deduplicated
      ? 'These frames were already stored with the same content hash. Stopframe returned the existing project instead of storing it twice.'
      : 'Saved to the Stopframe database. Anyone with this link can open the project.';
    setSaveStatus(
      data.deduplicated ? 'This exact project already exists. Share link ready.' : 'Project saved. Share link ready.',
      'ok'
    );
    state.dirty = false;
  } catch (error) {
    const detail = error && error.message ? error.message : '';
    setSaveStatus(`Could not save the project. ${detail || 'Check your connection and try again.'}`, 'error');
  } finally {
    state.saving = false;
    els.btnSave.textContent = 'Save project';
    syncUI();
  }
}

async function copyShareLink() {
  const link = els.shareLink.value;
  if (!link) return;
  let copied = false;
  try {
    await navigator.clipboard.writeText(link);
    copied = true;
  } catch (error) {
    els.shareLink.focus();
    els.shareLink.select();
    try {
      copied = document.execCommand('copy');
    } catch (copyError) {
      copied = false;
    }
  }
  els.btnCopy.textContent = copied ? 'Copied' : 'Select';
  setSaveStatus(copied ? 'Share link copied.' : 'Select the link and copy it.', copied ? 'ok' : 'error');
  setTimeout(() => {
    els.btnCopy.textContent = 'Copy';
  }, 1800);
}

/* ---------- export ---------- */

function canExport() {
  if (state.exporting || state.saving) return false;
  if (state.frames.length === 0) {
    setExportStatus('Add at least one frame before exporting.', 'error');
    return false;
  }
  return true;
}

function beginExport() {
  stopPlayback();
  state.exporting = true;
  syncUI();
}

function endExport() {
  state.exporting = false;
  syncUI();
}

async function loadAllFrames() {
  return Promise.all(state.frames.map((frame) => loadImage(frame.dataUrl)));
}

async function exportWebm() {
  if (!canExport()) return;
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
    setExportStatus('This browser cannot record a WebM video. Try Chrome, Edge or Firefox. You can still export a GIF, a zip of frames, or save the project.', 'error');
    return;
  }
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type));
  if (!mime) {
    setExportStatus('This browser has no WebM recorder. Try Chrome, Edge or Firefox. You can still export a GIF, a zip of frames, or save the project.', 'error');
    return;
  }
  beginExport();
  let stream = null;
  try {
    const [W, H] = OUT_SIZES[state.aspect];
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { alpha: false });
    const images = await loadAllFrames();

    let manualFrames = true;
    try {
      stream = canvas.captureStream(0);
    } catch (error) {
      stream = canvas.captureStream(state.fps);
      manualFrames = false;
    }
    const track = stream.getVideoTracks()[0];
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8000000 });
    const chunks = [];
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data && event.data.size > 0) chunks.push(event.data);
    });
    const finished = new Promise((resolve, reject) => {
      recorder.addEventListener('stop', resolve, { once: true });
      recorder.addEventListener('error', (event) => reject((event && event.error) || new Error('The video recorder failed.')), { once: true });
    });

    drawCover(ctx, images[0], W, H);
    recorder.start(200);
    const frameMs = 1000 / state.fps;
    for (let i = 0; i < images.length; i++) {
      setExportStatus(`Recording WebM ${W} × ${H}: frame ${i + 1} of ${images.length}…`);
      drawCover(ctx, images[i], W, H);
      if (manualFrames && track && typeof track.requestFrame === 'function') track.requestFrame();
      await sleep(frameMs);
    }
    await sleep(Math.max(140, frameMs));
    recorder.stop();
    await finished;
    stream.getTracks().forEach((t) => t.stop());
    stream = null;

    const blob = new Blob(chunks, { type: 'video/webm' });
    if (blob.size === 0) throw new Error('The video recorder produced an empty file. Try GIF export or another browser.');
    const filename = `stopframe-${slugify(els.projectName.value)}-${W}x${H}.webm`;
    triggerDownload(blob, filename);
    setExportStatus(`WebM saved: ${W} × ${H}, ${images.length} ${images.length === 1 ? 'frame' : 'frames'} at ${state.fps} fps. Check your downloads.`, 'ok');
  } catch (error) {
    setExportStatus(error && error.message ? error.message : 'WebM export failed. Try again, or use GIF export.', 'error');
  } finally {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    endExport();
  }
}

async function exportGif() {
  if (!canExport()) return;
  beginExport();
  try {
    const [W0, H0] = OUT_SIZES[state.aspect];
    const scale = Math.min(1, GIF_MAX_SIDE / Math.max(W0, H0));
    const W = Math.max(1, Math.round(W0 * scale));
    const H = Math.max(1, Math.round(H0 * scale));
    const images = await loadAllFrames();
    const delay = Math.round(1000 / state.fps);
    const bytes = await makeGif(images, W, H, delay, drawCover, (stage, index, total) => {
      setExportStatus(`Encoding GIF ${W} × ${H}: ${stage === 'sample' ? 'reading colours' : 'writing frame'} ${index + 1} of ${total}…`);
    });
    const blob = new Blob([bytes], { type: 'image/gif' });
    const filename = `stopframe-${slugify(els.projectName.value)}-${W}x${H}.gif`;
    triggerDownload(blob, filename);
    setExportStatus(`GIF saved: ${W} × ${H}, ${images.length} ${images.length === 1 ? 'frame' : 'frames'} at ${state.fps} fps, loops forever. Check your downloads.`, 'ok');
  } catch (error) {
    setExportStatus(error && error.message ? error.message : 'GIF export failed. Try again.', 'error');
  } finally {
    endExport();
  }
}

/* ---------- zip ---------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dataUrlToBytes(dataUrl) {
  const comma = dataUrl.indexOf(',');
  const binary = atob(dataUrl.slice(comma + 1));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function zipStore(files) {
  const encoder = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const now = new Date();
  const time = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
  const date = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = file.bytes;
    const crc = crc32(data);

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    parts.push(local, data);

    const cd = new Uint8Array(46 + name.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cd.set(name, 46);
    central.push(cd);

    offset += local.length + data.length;
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  return new Blob([...parts, ...central, eocd], { type: 'application/zip' });
}

async function exportZip() {
  if (!canExport()) return;
  beginExport();
  try {
    setExportStatus('Packing frames into a zip…');
    await sleep(0);
    const files = state.frames.map((frame, index) => ({
      name: `frame-${String(index + 1).padStart(3, '0')}.jpg`,
      bytes: dataUrlToBytes(frame.dataUrl),
    }));
    const blob = zipStore(files);
    const filename = `stopframe-${slugify(els.projectName.value)}-frames.zip`;
    triggerDownload(blob, filename);
    setExportStatus(`Zip saved: ${files.length} JPEG ${files.length === 1 ? 'frame' : 'frames'}, in order. Check your downloads.`, 'ok');
  } catch (error) {
    setExportStatus(error && error.message ? error.message : 'Zip export failed. Try again.', 'error');
  } finally {
    endExport();
  }
}

/* ---------- events ---------- */

function bindEvents() {
  els.btnCamera.addEventListener('click', toggleCamera);
  els.btnFlip.addEventListener('click', flipCamera);
  els.btnPick.addEventListener('click', () => els.fileInput.click());
  els.fileInput.addEventListener('change', async () => {
    const files = els.fileInput.files;
    await addPhotoFiles(files);
    els.fileInput.value = '';
  });
  els.btnShoot.addEventListener('click', captureFrame);

  els.onionOn.addEventListener('change', () => {
    state.onionOn = els.onionOn.checked;
    syncUI();
  });
  els.onionRange.addEventListener('input', () => {
    state.onion = clampNum(Number(els.onionRange.value) / 100, 0, 1, 0.45);
    syncUI();
  });
  els.gridOn.addEventListener('change', () => {
    state.grid = els.gridOn.checked;
    updateStage();
  });

  els.fpsRange.addEventListener('input', () => {
    state.fps = clampInt(els.fpsRange.value, 1, 24, 8);
    if (state.playing) stopPlayback();
    syncUI();
  });
  els.loopOn.addEventListener('change', () => {
    state.loop = els.loopOn.checked;
  });
  els.btnPlay.addEventListener('click', togglePlayback);

  els.aspectField.addEventListener('change', (event) => {
    const input = event.target.closest('input[name="aspect"]');
    if (!input) return;
    state.aspect = input.value === '9:16' ? '9:16' : '1:1';
    els.stage.classList.toggle('vertical', state.aspect === '9:16');
    if (state.playing) stopPlayback();
    syncUI();
  });

  els.projectName.addEventListener('input', () => {
    state.dirty = true;
  });

  els.btnSave.addEventListener('click', saveProject);
  els.btnCopy.addEventListener('click', copyShareLink);
  els.btnWebm.addEventListener('click', exportWebm);
  els.btnGif.addEventListener('click', exportGif);
  els.btnZip.addEventListener('click', exportZip);

  els.frameStrip.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-act]');
    if (!button) return;
    const card = button.closest('.frame-card');
    if (!card) return;
    const index = state.frames.findIndex((frame) => String(frame.id) === card.dataset.id);
    if (index < 0) return;
    const action = button.dataset.act;
    if (action === 'select') selectFrame(index);
    else if (action === 'left') moveFrame(index, index - 1);
    else if (action === 'right') moveFrame(index, index + 1);
    else if (action === 'dup') duplicateFrame(index);
    else if (action === 'del') deleteFrame(index);
  });

  els.frameStrip.addEventListener('dragstart', (event) => {
    const card = event.target.closest ? event.target.closest('.frame-card') : null;
    if (!card) return;
    dragId = card.dataset.id;
    card.classList.add('dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', dragId);
    }
  });
  els.frameStrip.addEventListener('dragover', (event) => {
    if (!dragId) return;
    const card = event.target.closest ? event.target.closest('.frame-card') : null;
    if (!card) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    els.frameStrip.querySelectorAll('.drop-target').forEach((el) => {
      if (el !== card) el.classList.remove('drop-target');
    });
    if (card.dataset.id !== dragId) card.classList.add('drop-target');
  });
  els.frameStrip.addEventListener('drop', (event) => {
    if (!dragId) return;
    const card = event.target.closest ? event.target.closest('.frame-card') : null;
    if (!card) return;
    event.preventDefault();
    const from = state.frames.findIndex((frame) => String(frame.id) === dragId);
    const to = state.frames.findIndex((frame) => String(frame.id) === card.dataset.id);
    dragId = null;
    if (from >= 0 && to >= 0 && from !== to) moveFrame(from, to);
    else renderStrip();
  });
  els.frameStrip.addEventListener('dragend', () => {
    dragId = null;
    els.frameStrip.querySelectorAll('.dragging, .drop-target').forEach((el) => {
      el.classList.remove('dragging', 'drop-target');
    });
  });

  window.addEventListener('beforeunload', (event) => {
    if (state.dirty && state.frames.length > 0 && !state.exporting) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}

/* ---------- boot ---------- */

function init() {
  bindEvents();
  renderAll();
  const params = new URLSearchParams(location.search);
  const sharedId = params.get('p');
  if (sharedId) loadShared(sharedId.trim());
}

init();
