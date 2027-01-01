// Stopframe API: a Cloudflare Worker with a D1 database.
// Stores project metadata and frames, deduplicates by content hash,
// serves share links and the public gallery, and keeps usage counters.

const SITE = 'https://stopframe.pages.dev';
const MAX_FRAMES = 60;
const MAX_FRAME_CHARS = 400000;
const MAX_TOTAL_CHARS = 8000000;

const LOCAL_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:8000',
  'http://127.0.0.1:8000',
];

const DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const ID_RE = /^[a-f0-9]{8,32}$/;

function allowedOrigin(origin) {
  if (!origin) return SITE;
  if (origin === SITE) return origin;
  if (/^https:\/\/([a-z0-9-]+\.)?stopframe\.pages\.dev$/.test(origin)) return origin;
  if (LOCAL_ORIGINS.includes(origin)) return origin;
  return SITE;
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': allowedOrigin(origin),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(origin),
    },
  });
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  return toHex(await crypto.subtle.digest('SHA-256', bytes));
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function cleanSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    onion: clampInt(s.onion, 0, 100, 45),
    onionOn: s.onionOn !== false,
    grid: s.grid !== false,
    loop: s.loop !== false,
    aspect: s.aspect === '9:16' ? '9:16' : '1:1',
  };
}

function publicProject(row) {
  let settings = {};
  try {
    settings = JSON.parse(row.settings || '{}');
  } catch (e) {
    settings = {};
  }
  return {
    id: row.id,
    name: row.name,
    fps: row.fps,
    frameCount: row.frame_count,
    width: row.width,
    height: row.height,
    settings,
    createdAt: row.created_at,
    shareUrl: `${SITE}/?p=${row.id}`,
  };
}

async function bump(env, name, amount) {
  const add = amount || 1;
  await env.DB.prepare(
    'INSERT INTO counters (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = value + ?'
  )
    .bind(name, add, add)
    .run();
}

async function readCounters(env) {
  const { results } = await env.DB.prepare('SELECT name, value FROM counters').all();
  const counters = {
    projects_saved: 0,
    frames_stored: 0,
    saves_duplicate: 0,
    project_views: 0,
    gallery_views: 0,
  };
  for (const row of results || []) counters[row.name] = row.value;
  return counters;
}

async function statsFor(env) {
  const counters = await readCounters(env);
  const totals = await env.DB.prepare(
    'SELECT COUNT(*) AS projects, COALESCE(SUM(frame_count), 0) AS frames FROM projects'
  ).first();
  return {
    projects: totals ? totals.projects : 0,
    frames: totals ? totals.frames : 0,
    counters,
  };
}

async function createProject(request, env, origin) {
  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json({ error: 'Send the project as JSON.' }, 400, origin);
  }
  if (!body || typeof body !== 'object') {
    return json({ error: 'Send the project as JSON.' }, 400, origin);
  }

  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
  if (!name) return json({ error: 'A project name is required.' }, 400, origin);

  const fps = Number(body.fps);
  if (!Number.isInteger(fps) || fps < 1 || fps > 24) {
    return json({ error: 'Frames per second must be a whole number from 1 to 24.' }, 400, origin);
  }

  const rawFrames = Array.isArray(body.frames) ? body.frames : [];
  if (rawFrames.length < 1) return json({ error: 'Add at least one frame.' }, 400, origin);
  if (rawFrames.length > MAX_FRAMES) {
    return json({ error: `A project can store up to ${MAX_FRAMES} frames.` }, 400, origin);
  }

  const frames = [];
  let totalChars = 0;
  for (const candidate of rawFrames) {
    if (typeof candidate !== 'string' || !DATA_URL_RE.test(candidate)) {
      return json({ error: 'Every frame must be a JPEG, PNG or WebP image.' }, 400, origin);
    }
    if (candidate.length > MAX_FRAME_CHARS) {
      return json({ error: 'A frame is too large to store. Use fewer frames or a smaller size.' }, 413, origin);
    }
    totalChars += candidate.length;
    if (totalChars > MAX_TOTAL_CHARS) {
      return json({ error: 'This project is too large to store. Use fewer frames.' }, 413, origin);
    }
    frames.push(candidate);
  }

  const width = clampInt(body.width, 1, 8192, 720);
  const height = clampInt(body.height, 1, 8192, 720);
  const settings = cleanSettings(body.settings);

  // Content hash: name, fps, size, settings and every ordered frame.
  const frameHashes = [];
  for (const frame of frames) frameHashes.push(await sha256Hex(frame));
  const contentHash = await sha256Hex(
    JSON.stringify({ name, fps, width, height, settings, frames: frameHashes })
  );

  const existing = await env.DB.prepare('SELECT * FROM projects WHERE content_hash = ?')
    .bind(contentHash)
    .first();
  if (existing) {
    await bump(env, 'saves_duplicate');
    return json(
      { project: publicProject(existing), deduplicated: true, shareUrl: `${SITE}/?p=${existing.id}` },
      200,
      origin
    );
  }

  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const now = new Date().toISOString();
  const insert = await env.DB.prepare(
    'INSERT INTO projects (id, content_hash, name, fps, frame_count, width, height, settings, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(content_hash) DO NOTHING'
  )
    .bind(id, contentHash, name, fps, frames.length, width, height, JSON.stringify(settings), now)
    .run();

  if (!insert.meta || !insert.meta.changes) {
    const raced = await env.DB.prepare('SELECT * FROM projects WHERE content_hash = ?')
      .bind(contentHash)
      .first();
    if (!raced) return json({ error: 'The project could not be saved. Try again.' }, 500, origin);
    await bump(env, 'saves_duplicate');
    return json(
      { project: publicProject(raced), deduplicated: true, shareUrl: `${SITE}/?p=${raced.id}` },
      200,
      origin
    );
  }

  const statements = frames.map((dataUrl, index) =>
    env.DB.prepare('INSERT INTO frames (project_id, idx, data_url) VALUES (?, ?, ?)').bind(id, index, dataUrl)
  );
  statements.push(
    env.DB.prepare(
      "INSERT INTO counters (name, value) VALUES ('projects_saved', 1) ON CONFLICT(name) DO UPDATE SET value = value + 1"
    )
  );
  statements.push(
    env.DB.prepare(
      "INSERT INTO counters (name, value) VALUES ('frames_stored', ?) ON CONFLICT(name) DO UPDATE SET value = value + ?"
    ).bind(frames.length, frames.length)
  );

  try {
    await env.DB.batch(statements);
  } catch (e) {
    await env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(id).run().catch(() => {});
    return json({ error: 'The frames could not be stored. Try again.' }, 500, origin);
  }

  const project = publicProject({
    id,
    name,
    fps,
    frame_count: frames.length,
    width,
    height,
    settings: JSON.stringify(settings),
    created_at: now,
  });
  return json({ project, deduplicated: false, shareUrl: `${SITE}/?p=${id}` }, 201, origin);
}

async function listProjects(env, origin) {
  const { results } = await env.DB.prepare(
    'SELECT p.id, p.name, p.fps, p.frame_count, p.width, p.height, p.settings, p.created_at, ' +
      '(SELECT data_url FROM frames WHERE project_id = p.id ORDER BY idx LIMIT 1) AS cover ' +
      'FROM projects p ORDER BY p.created_at DESC LIMIT 24'
  ).all();
  const stats = await statsFor(env);
  await bump(env, 'gallery_views');
  const projects = (results || []).map((row) => ({
    id: row.id,
    name: row.name,
    fps: row.fps,
    frameCount: row.frame_count,
    width: row.width,
    height: row.height,
    settings: (() => {
      try {
        return JSON.parse(row.settings || '{}');
      } catch (e) {
        return {};
      }
    })(),
    createdAt: row.created_at,
    cover: row.cover || null,
    shareUrl: `${SITE}/?p=${row.id}`,
  }));
  return json({ projects, total: stats.projects, stats }, 200, origin);
}

async function getProject(env, id, origin) {
  const row = await env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(id).first();
  if (!row) return json({ error: 'Project not found.' }, 404, origin);
  const { results } = await env.DB.prepare(
    'SELECT data_url FROM frames WHERE project_id = ? ORDER BY idx'
  )
    .bind(id)
    .all();
  await bump(env, 'project_views');
  return json(
    {
      project: publicProject(row),
      frames: (results || []).map((r) => r.data_url),
      shareUrl: `${SITE}/?p=${row.id}`,
    },
    200,
    origin
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    try {
      if (url.pathname === '/' || url.pathname === '/health') {
        return json(
          {
            ok: true,
            service: 'stopframe-api',
            endpoints: ['/api/projects', '/api/projects/:id', '/api/stats'],
          },
          200,
          origin
        );
      }

      if (url.pathname === '/api/stats' && request.method === 'GET') {
        return json(await statsFor(env), 200, origin);
      }

      if (url.pathname === '/api/projects') {
        if (request.method === 'GET') return await listProjects(env, origin);
        if (request.method === 'POST') return await createProject(request, env, origin);
        return json({ error: 'Method not allowed.' }, 405, origin);
      }

      const match = url.pathname.match(/^\/api\/projects\/([a-f0-9]{8,32})$/);
      if (match) {
        if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, origin);
        return await getProject(env, match[1], origin);
      }

      return json({ error: 'Not found.' }, 404, origin);
    } catch (error) {
      return json({ error: 'The Stopframe service hit an error. Try again.' }, 500, origin);
    }
  },
};
