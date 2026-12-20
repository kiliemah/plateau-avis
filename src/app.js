import { createServer as createHttpServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { validateReview } from './validate.js';
import { insertReview, listReviews } from './db.js';
import { createRateLimiter } from './rate-limit.js';

const PUBLIC_DIR = path.join(import.meta.dirname, '..', 'public');
const MAX_BODY_BYTES = 12 * 1024;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

/** Static assets exposed on fixed paths (no directory traversal possible). */
const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
};

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export function createServer({
  db,
  publicDir = PUBLIC_DIR,
  rateLimiter = createRateLimiter(),
  now = () => new Date(),
} = {}) {
  return createHttpServer(async (req, res) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url, { db, rateLimiter, now });
      } else {
        await handleStatic(req, res, url, publicDir);
      }
    } catch (err) {
      if (err && err.code === 'TOO_LARGE') {
        sendJson(res, 413, { error: 'Le message est trop volumineux.' });
        return;
      }
      console.error('unhandled error:', err);
      if (!res.headersSent) sendJson(res, 500, { error: 'Erreur interne. Réessayez dans un instant.' });
      else res.end();
    }
  });
}

/* ---------------------------------- API ---------------------------------- */

async function handleApi(req, res, url, { db, rateLimiter, now }) {
  if (url.pathname === '/api/health') {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'Méthode non autorisée.' }, { Allow: 'GET' });
    return sendJson(res, 200, { status: 'ok' });
  }

  if (url.pathname === '/api/reviews') {
    if (req.method === 'GET') return listRoute(res, url, db);
    if (req.method === 'POST') return createRoute(req, res, db, rateLimiter, now);
    return sendJson(res, 405, { error: 'Méthode non autorisée.' }, { Allow: 'GET, POST' });
  }

  return sendJson(res, 404, { error: 'Ressource inconnue.' });
}

function listRoute(res, url, db) {
  const rawLimit = Number.parseInt(url.searchParams.get('limit') ?? '', 10);
  const rawOffset = Number.parseInt(url.searchParams.get('offset') ?? '', 10);
  const limit = Number.isInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), MAX_LIMIT) : DEFAULT_LIMIT;
  const offset = Number.isInteger(rawOffset) && rawOffset > 0 ? rawOffset : 0;
  const { reviews, total, average } = listReviews(db, { limit, offset });
  return sendJson(res, 200, { reviews, total, average, limit, offset });
}

async function createRoute(req, res, db, rateLimiter, now) {
  const contentType = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    return sendJson(res, 415, { error: 'Le contenu doit être envoyé en JSON.' });
  }

  const ip = clientIp(req);
  const verdict = rateLimiter(ip);
  if (!verdict.allowed) {
    return sendJson(res, 429, { error: 'Trop d’avis envoyés coup sur coup. Réessayez dans quelques minutes.' }, {
      'Retry-After': String(verdict.retryAfter),
    });
  }

  const raw = await readBody(req, MAX_BODY_BYTES);
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return sendJson(res, 400, { error: 'Le corps de la requête n’est pas un JSON valide.' });
  }

  const result = validateReview(payload);
  if (!result.ok) return sendJson(res, 400, { errors: result.errors });

  if (result.value.honeypot) {
    // Bot trap: pretend success, store nothing.
    return sendJson(res, 201, { review: null });
  }

  const review = insertReview(db, result.value, now().toISOString());
  return sendJson(res, 201, { review });
}

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('too large'), { code: 'TOO_LARGE' }));
        req.pause();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/* --------------------------------- Static -------------------------------- */

async function handleStatic(req, res, url, publicDir) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendHtml(res, 405, '<h1>405</h1><p>Méthode non autorisée.</p>');
  }
  const entry = STATIC_FILES[url.pathname];
  if (!entry) {
    return sendHtml(res, 404, '<h1>404</h1><p>Cette page n’existe pas.</p>');
  }
  const [file, type] = entry;
  const body = await readFile(path.join(publicDir, file));
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': body.length,
    'Cache-Control': 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

/* --------------------------------- Helpers ------------------------------- */

function sendJson(res, status, data, extra = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extra,
  });
  res.end(body);
}

function sendHtml(res, status, body) {
  const html = `<!doctype html><html lang="fr"><meta charset="utf-8"><title>${status}</title>${body}</html>`;
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}
