export const GAME_MIN = 2;
export const GAME_MAX = 80;
export const AUTHOR_MAX = 50;
export const RATING_MIN = 1;
export const RATING_MAX = 5;
export const COMMENT_MIN = 10;
export const COMMENT_MAX = 1500;
export const RECOMMEND_VALUES = ['oui', 'peut-etre', 'non'];

/** Collapse whitespace and trim; non-strings become ''. */
function clean(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

/** Same as clean() but keeps line breaks (single blank line max). */
function cleanMultiline(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Validate a submitted review payload.
 * Returns { ok: true, value } or { ok: false, errors: { field: message } }.
 */
export function validateReview(input) {
  const raw = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const errors = {};

  const game = clean(raw.game);
  if (game.length < GAME_MIN) {
    errors.game = 'Indiquez le nom du jeu (2 caractères minimum).';
  } else if (game.length > GAME_MAX) {
    errors.game = `Le nom du jeu ne doit pas dépasser ${GAME_MAX} caractères.`;
  }

  let author = clean(raw.author);
  if (author.length === 0) {
    author = 'Anonyme';
  } else if (author.length > AUTHOR_MAX) {
    errors.author = `Le prénom ne doit pas dépasser ${AUTHOR_MAX} caractères.`;
  }

  let rating = Number.NaN;
  if (typeof raw.rating === 'number') {
    rating = raw.rating;
  } else if (typeof raw.rating === 'string' && /^\d+$/.test(raw.rating.trim())) {
    rating = Number(raw.rating.trim());
  }
  if (!Number.isInteger(rating) || rating < RATING_MIN || rating > RATING_MAX) {
    errors.rating = `Choisissez une note de ${RATING_MIN} à ${RATING_MAX}.`;
  }

  const recommend = typeof raw.recommend === 'string' ? raw.recommend.trim().toLowerCase() : '';
  if (!RECOMMEND_VALUES.includes(recommend)) {
    errors.recommend = 'Dites si vous recommandez ce jeu.';
  }

  const comment = cleanMultiline(raw.comment);
  if (comment.length < COMMENT_MIN) {
    errors.comment = `Écrivez au moins ${COMMENT_MIN} caractères.`;
  } else if (comment.length > COMMENT_MAX) {
    errors.comment = `Le commentaire ne doit pas dépasser ${COMMENT_MAX} caractères.`;
  }

  const honeypot = typeof raw.website === 'string' ? raw.website.trim() : '';

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value: { game, author, rating, recommend, comment, honeypot } };
}
