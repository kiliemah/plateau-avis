import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createServer } from '../src/app.js';
import { createStore } from '../src/db.js';
import { createRateLimiter } from '../src/rate-limit.js';

const DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
const skip = DATABASE_URL
  ? false
  : 'TEST_DATABASE_URL non défini — tests API PostgreSQL ignorés (voir README).';

const GOOD = {
  game: 'Azul',
  rating: 5,
  recommend: 'oui',
  comment: 'Superbe jeu de pose de tuiles, très élégant et tendu.',
};

describe('API PostgreSQL', { skip }, () => {
  let store;
  let server;
  let base;
  let admin;

  const post = (body, headers = {}) =>
    fetch(`${base}/api/reviews`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });

  before(async () => {
    store = createStore(DATABASE_URL);
    await store.init();
    admin = new pg.Pool({ connectionString: DATABASE_URL });
    // Limiteur large pour les tests courants ; le test de quota a son propre serveur.
    server = createServer({ store, rateLimiter: createRateLimiter({ max: 1000, windowMs: 60_000 }) });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await store.close();
    await admin.end();
  });

  beforeEach(async () => {
    await admin.query('TRUNCATE reviews RESTART IDENTITY');
  });

  it('GET /api/health répond ok', async () => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
  });

  it('POST /api/reviews enregistre un avis et GET le retourne avec les stats', async () => {
    const res = await post(GOOD);
    assert.equal(res.status, 201);
    const created = await res.json();
    assert.equal(created.review.game, 'Azul');
    assert.equal(created.review.author, 'Anonyme');
    assert.ok(created.review.id > 0);
    assert.match(created.review.created_at, /^\d{4}-\d{2}-\d{2}T/);

    const list = await (await fetch(`${base}/api/reviews`)).json();
    assert.equal(list.total, 1);
    assert.equal(list.average, 5);
    assert.equal(list.reviews.length, 1);
    assert.equal(list.reviews[0].comment, GOOD.comment);
  });

  it('POST invalide renvoie 400 avec les erreurs par champ', async () => {
    const res = await post({ game: '', rating: 9, recommend: 'oui', comment: 'court' });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.ok(body.errors.game);
    assert.ok(body.errors.rating);
    assert.ok(body.errors.comment);
  });

  it('un content-type non JSON est refusé (415)', async () => {
    const res = await fetch(`${base}/api/reviews`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify(GOOD),
    });
    assert.equal(res.status, 415);
  });

  it('un JSON malformé renvoie 400', async () => {
    const res = await fetch(`${base}/api/reviews`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"game": ',
    });
    assert.equal(res.status, 400);
  });

  it('un corps trop volumineux renvoie 413', async () => {
    const res = await post({ ...GOOD, comment: 'x'.repeat(20_000) });
    assert.equal(res.status, 413);
  });

  it('le honeypot rempli est ignoré silencieusement (201 mais non stocké)', async () => {
    const res = await post({ ...GOOD, website: 'https://spam.example' });
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.review, null);
    const list = await (await fetch(`${base}/api/reviews`)).json();
    assert.equal(list.total, 0);
  });

  it('la limite de débit renvoie 429 après le quota', async () => {
    const limited = createServer({ store, rateLimiter: createRateLimiter({ max: 3, windowMs: 60_000 }) });
    await new Promise((resolve) => limited.listen(0, '127.0.0.1', resolve));
    const limitedBase = `http://127.0.0.1:${limited.address().port}`;
    try {
      for (let i = 0; i < 3; i += 1) {
        const res = await fetch(`${limitedBase}/api/reviews`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(GOOD),
        });
        assert.equal(res.status, 201, `envoi ${i + 1}`);
      }
      const res = await fetch(`${limitedBase}/api/reviews`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(GOOD),
      });
      assert.equal(res.status, 429);
      assert.ok(res.headers.get('retry-after'));
    } finally {
      await new Promise((resolve) => limited.close(resolve));
    }
  });

  it('les avis sont listés du plus récent au plus ancien et la moyenne est calculée', async () => {
    await post({ ...GOOD, game: 'Catan', rating: 3 });
    await post({ ...GOOD, game: 'Root', rating: 5 });
    const list = await (await fetch(`${base}/api/reviews`)).json();
    assert.equal(list.total, 2);
    assert.equal(list.average, 4);
    assert.equal(list.reviews[0].game, 'Root');
    assert.equal(list.reviews[1].game, 'Catan');
  });

  it('la pagination limit/offset fonctionne', async () => {
    await post({ ...GOOD, game: 'Un' });
    await post({ ...GOOD, game: 'Deux' });
    await post({ ...GOOD, game: 'Trois' });
    const page = await (await fetch(`${base}/api/reviews?limit=1&offset=1`)).json();
    assert.equal(page.total, 3);
    assert.equal(page.reviews.length, 1);
    assert.equal(page.reviews[0].game, 'Deux');
    assert.equal(page.limit, 1);
    assert.equal(page.offset, 1);
  });

  it('la page d’accueil est servie en HTML avec les en-têtes de sécurité', async () => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    const html = await res.text();
    assert.match(html, /<form id="review-form"/);
  });

  it('une route API inconnue renvoie 404 JSON', async () => {
    const res = await fetch(`${base}/api/nope`);
    assert.equal(res.status, 404);
    assert.match(res.headers.get('content-type'), /application\/json/);
  });
});
