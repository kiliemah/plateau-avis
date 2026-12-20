import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from '../src/app.js';
import { openDb } from '../src/db.js';
import { createRateLimiter } from '../src/rate-limit.js';

const GOOD = {
  game: 'Azul',
  rating: 5,
  recommend: 'oui',
  comment: 'Superbe jeu de pose de tuiles, très élégant et tendu.',
};

async function startApp(opts = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'plateau-test-'));
  const db = openDb(path.join(dir, 'test.db'));
  const server = createServer({ db, ...opts });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    db,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const post = (base, body, headers = {}) =>
  fetch(`${base}/api/reviews`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

test('GET /api/health répond ok', async () => {
  const app = await startApp();
  try {
    const res = await fetch(`${app.base}/api/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
  } finally {
    await app.close();
  }
});

test('POST /api/reviews enregistre un avis et GET le retourne avec les stats', async () => {
  const app = await startApp();
  try {
    const res = await post(app.base, GOOD);
    assert.equal(res.status, 201);
    const created = await res.json();
    assert.equal(created.review.game, 'Azul');
    assert.equal(created.review.author, 'Anonyme');
    assert.ok(created.review.id > 0);

    const list = await (await fetch(`${app.base}/api/reviews`)).json();
    assert.equal(list.total, 1);
    assert.equal(list.average, 5);
    assert.equal(list.reviews.length, 1);
    assert.equal(list.reviews[0].comment, GOOD.comment);
  } finally {
    await app.close();
  }
});

test('POST invalide renvoie 400 avec les erreurs par champ', async () => {
  const app = await startApp();
  try {
    const res = await post(app.base, { game: '', rating: 9, recommend: 'oui', comment: 'court' });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.ok(body.errors.game);
    assert.ok(body.errors.rating);
    assert.ok(body.errors.comment);
  } finally {
    await app.close();
  }
});

test('un content-type non JSON est refusé (415)', async () => {
  const app = await startApp();
  try {
    const res = await fetch(`${app.base}/api/reviews`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify(GOOD),
    });
    assert.equal(res.status, 415);
  } finally {
    await app.close();
  }
});

test('un JSON malformé renvoie 400', async () => {
  const app = await startApp();
  try {
    const res = await fetch(`${app.base}/api/reviews`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"game": ',
    });
    assert.equal(res.status, 400);
  } finally {
    await app.close();
  }
});

test('un corps trop volumineux renvoie 413', async () => {
  const app = await startApp();
  try {
    const res = await post(app.base, { ...GOOD, comment: 'x'.repeat(20_000) });
    assert.equal(res.status, 413);
  } finally {
    await app.close();
  }
});

test('le honeypot rempli est ignoré silencieusement (201 mais non stocké)', async () => {
  const app = await startApp();
  try {
    const res = await post(app.base, { ...GOOD, website: 'https://spam.example' });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.review, null);
    const list = await (await fetch(`${app.base}/api/reviews`)).json();
    assert.equal(list.total, 0);
  } finally {
    await app.close();
  }
});

test('la limite de débit renvoie 429 après le quota', async () => {
  const app = await startApp({ rateLimiter: createRateLimiter({ max: 3, windowMs: 60_000 }) });
  try {
    for (let i = 0; i < 3; i++) {
      const res = await post(app.base, GOOD);
      assert.equal(res.status, 201, `envoi ${i + 1}`);
    }
    const res = await post(app.base, GOOD);
    assert.equal(res.status, 429);
    assert.ok(res.headers.get('retry-after'));
  } finally {
    await app.close();
  }
});

test('les avis sont listés du plus récent au plus ancien et la moyenne est calculée', async () => {
  const app = await startApp();
  try {
    await post(app.base, { ...GOOD, game: 'Catan', rating: 3 });
    await post(app.base, { ...GOOD, game: 'Root', rating: 5 });
    const list = await (await fetch(`${app.base}/api/reviews`)).json();
    assert.equal(list.total, 2);
    assert.equal(list.average, 4);
    assert.equal(list.reviews[0].game, 'Root');
    assert.equal(list.reviews[1].game, 'Catan');
  } finally {
    await app.close();
  }
});

test('la page d’accueil est servie en HTML avec les en-têtes de sécurité', async () => {
  const app = await startApp();
  try {
    const res = await fetch(`${app.base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    const html = await res.text();
    assert.match(html, /<form id="review-form"/);
  } finally {
    await app.close();
  }
});

test('une route API inconnue renvoie 404 JSON', async () => {
  const app = await startApp();
  try {
    const res = await fetch(`${app.base}/api/nope`);
    assert.equal(res.status, 404);
    assert.match(res.headers.get('content-type'), /application\/json/);
  } finally {
    await app.close();
  }
});
