import pg from 'pg';

const { Pool } = pg;

/**
 * Postgres-backed store for reviews.
 *
 * Interface: init(), insertReview(review, createdAtIso), listReviews({ limit, offset }), close().
 * `created_at` is TIMESTAMPTZ and is serialized to an ISO-8601 string.
 */
export function createStore(connectionString) {
  if (!connectionString) {
    throw new Error('DATABASE_URL est requis (PostgreSQL).');
  }

  const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000 });
  pool.on('error', (err) => console.error('postgres pool error:', err.message));

  return {
    async init() {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS reviews (
          id SERIAL PRIMARY KEY,
          game TEXT NOT NULL,
          author TEXT NOT NULL,
          rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
          recommend TEXT NOT NULL CHECK (recommend IN ('oui', 'peut-etre', 'non')),
          comment TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS idx_reviews_created ON reviews (created_at DESC, id DESC);
      `);
    },

    async insertReview(review, createdAt = new Date().toISOString()) {
      const { rows } = await pool.query(
        `INSERT INTO reviews (game, author, rating, recommend, comment, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, game, author, rating, recommend, comment, created_at`,
        [review.game, review.author, review.rating, review.recommend, review.comment, createdAt],
      );
      return toReview(rows[0]);
    },

    async listReviews({ limit = 20, offset = 0 } = {}) {
      const [list, stats] = await Promise.all([
        pool.query(
          `SELECT id, game, author, rating, recommend, comment, created_at
             FROM reviews
            ORDER BY created_at DESC, id DESC
            LIMIT $1 OFFSET $2`,
          [limit, offset],
        ),
        pool.query('SELECT COUNT(*)::int AS total, AVG(rating)::float8 AS average FROM reviews'),
      ]);
      const { total, average } = stats.rows[0];
      return {
        reviews: list.rows.map(toReview),
        total,
        average: average == null ? null : Math.round(average * 10) / 10,
      };
    },

    async close() {
      await pool.end();
    },
  };
}

function toReview(row) {
  return {
    id: row.id,
    game: row.game,
    author: row.author,
    rating: row.rating,
    recommend: row.recommend,
    comment: row.comment,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}
