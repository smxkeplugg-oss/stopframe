const API = (window.STOPFRAME_API || '').replace(/\/+$/, '');

const els = {
  grid: document.getElementById('galleryGrid'),
  status: document.getElementById('galleryStatus'),
  stats: document.getElementById('galleryStats'),
  empty: document.getElementById('galleryEmpty'),
};

function fmtNumber(n) {
  const value = Number(n || 0);
  return Number.isFinite(value) ? value.toLocaleString() : '0';
}

function fmtDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function renderStats(stats) {
  if (!stats || !els.stats) return;
  const counters = stats.counters || {};
  const tiles = [
    [stats.projects, 'Projects stored'],
    [stats.frames, 'Frames stored'],
    [counters.project_views, 'Share link opens'],
    [counters.saves_duplicate, 'Duplicate saves skipped'],
  ];
  els.stats.textContent = '';
  for (const [value, label] of tiles) {
    const tile = document.createElement('div');
    tile.className = 'stat';
    const b = document.createElement('b');
    b.textContent = fmtNumber(value);
    const span = document.createElement('span');
    span.textContent = label;
    tile.append(b, span);
    els.stats.append(tile);
  }
}

function renderProjects(projects) {
  els.grid.textContent = '';
  for (const project of projects) {
    const card = document.createElement('article');
    card.className = 'g-card';

    const link = document.createElement('a');
    link.className = 'g-cover';
    link.href = `./?p=${encodeURIComponent(project.id)}`;
    link.setAttribute('aria-label', `Open ${project.name} in the studio`);
    if (project.cover) {
      const img = document.createElement('img');
      img.src = project.cover;
      img.alt = `First frame of ${project.name}`;
      img.loading = 'lazy';
      link.append(img);
    } else {
      const placeholder = document.createElement('span');
      placeholder.className = 'no-cover';
      placeholder.textContent = 'Stopframe';
      link.append(placeholder);
    }

    const meta = document.createElement('div');
    meta.className = 'g-meta';

    const title = document.createElement('h2');
    title.textContent = project.name;

    const settings = project.settings || {};
    const shape = settings.aspect === '9:16' ? 'vertical' : 'square';
    const frames = Number(project.frameCount || 0);
    const tags = document.createElement('p');
    tags.className = 'g-tags';
    tags.textContent = `${frames} ${frames === 1 ? 'frame' : 'frames'} · ${project.fps} fps · ${shape} · saved ${fmtDate(project.createdAt)}`;

    const open = document.createElement('a');
    open.className = 'btn primary g-open';
    open.href = `./?p=${encodeURIComponent(project.id)}`;
    open.textContent = 'Open in studio';

    meta.append(title, tags, open);
    card.append(link, meta);
    els.grid.append(card);
  }
}

async function loadGallery() {
  if (!API) {
    els.status.textContent = 'The gallery service address is missing.';
    els.status.className = 'hint error';
    return;
  }
  try {
    const res = await fetch(`${API}/api/projects`, { headers: { Accept: 'application/json' } });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      throw new Error((data && data.error) || `The service answered with status ${res.status}.`);
    }
    const projects = Array.isArray(data.projects) ? data.projects : [];
    renderStats(data.stats);
    renderProjects(projects);
    if (projects.length === 0) {
      els.status.hidden = true;
      els.empty.hidden = false;
    } else {
      els.status.hidden = true;
      els.empty.hidden = true;
    }
  } catch (error) {
    els.status.hidden = false;
    els.status.textContent = 'The gallery could not load right now. Check your connection and try again.';
    els.status.className = 'hint error';
    els.empty.hidden = true;
  }
}

loadGallery();
