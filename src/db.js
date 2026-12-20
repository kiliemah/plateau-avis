import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

/** Open (and if needed create) the SQLite review database. */
export function openDb(file) {
  if (file !== ':memory:') {
    mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game TEXT NOT NULL,
      author TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      recommend TEXT NOT NULL CHECK (recommend IN ('oui', 'peut-etre', 'non')),
      comment TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_reviews_created ON reviews (created_at DESC, id DESC);
  `);
  return db;
}

export function insertReview(db, review, createdAt = new Date().toISOString()) {
  const stmt = db.prepare(
    'INSERT INTO reviews (game, author, rating, recommend, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const info = stmt.run(review.game, review.author, review.rating, review.recommend, review.comment, createdAt);
  return {
    id: Number(info.lastInsertRowid),
    game: review.game,
    author: review.author,
    rating: review.rating,
    recommend: review.recommend,
    comment: review.comment,
    created_at: createdAt,
  };
}

export function listReviews(db, { limit = 20, offset = 0 } = {}) {
  const reviews = db
    .prepare(
      `SELECT id, game, author, rating, recommend, comment, created_at
         FROM reviews
        ORDER BY created_at DESC, id DESC
        LIMIT ? OFFSET ?`,
    )
    .all(limit, offset);
  const { total } = db.prepare('SELECT COUNT(*) AS total FROM reviews').get();
  const row = db.prepare('SELECT AVG(rating) AS average FROM reviews').get();
  const average = row.average == null ? null : Math.round(row.average * 10) / 10;
  return { reviews, total, average };
}
