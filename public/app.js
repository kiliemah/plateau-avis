const form = document.getElementById('review-form');
const listEl = document.getElementById('reviews');
const countEl = document.getElementById('review-count');
const averageEl = document.getElementById('average');
const emptyEl = document.getElementById('empty-state');
const statusEl = document.getElementById('form-status');
const moreBtn = document.getElementById('load-more');
const commentInput = document.getElementById('comment');
const counterEl = document.getElementById('comment-count');

const PAGE_SIZE = 10;
const COMMENT_MAX = 1500;
const FIELD_NAMES = ['game', 'rating', 'recommend', 'comment', 'author'];
const RECOMMEND_LABELS = {
  oui: 'Recommandé',
  'peut-etre': 'Peut-être',
  non: 'Déconseillé',
};

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' });
const numberFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

let shown = 0;
let total = 0;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function renderReview(review) {
  const item = el('li', 'review');

  const top = el('div', 'review__top');
  top.append(el('h3', 'review__game', review.game));

  const pips = el('span', 'review__pips');
  pips.setAttribute('role', 'img');
  pips.setAttribute('aria-label', `Note : ${review.rating} sur 5`);
  for (let i = 1; i <= 5; i += 1) {
    pips.append(el('span', i <= review.rating ? 'pip pip--on' : 'pip'));
  }
  top.append(pips);

  const text = el('p', 'review__text', review.comment);

  const meta = el('p', 'review__meta');
  meta.append(el('span', 'review__author', review.author));
  const date = new Date(review.created_at);
  const time = el('time', 'review__date', dateFormat.format(date));
  time.setAttribute('datetime', review.created_at);
  meta.append(time);
  meta.append(el('span', `chip chip--${review.recommend}`, RECOMMEND_LABELS[review.recommend] ?? review.recommend));

  item.append(top, text, meta);
  return item;
}

async function loadReviews({ append = false } = {}) {
  const offset = append ? shown : 0;
  let response;
  try {
    response = await fetch(`/api/reviews?limit=${PAGE_SIZE}&offset=${offset}`);
  } catch {
    return;
  }
  if (!response.ok) return;

  const data = await response.json();
  if (!append) listEl.replaceChildren();
  for (const review of data.reviews) listEl.append(renderReview(review));

  shown = offset + data.reviews.length;
  total = data.total;
  countEl.textContent = String(total);

  if (data.average != null) {
    averageEl.hidden = false;
    averageEl.textContent = `moyenne ${numberFormat.format(data.average)} / 5`;
  } else {
    averageEl.hidden = true;
  }

  emptyEl.hidden = total > 0;
  moreBtn.hidden = shown >= total;
}

moreBtn.addEventListener('click', () => loadReviews({ append: true }));

function updateCounter() {
  counterEl.textContent = `${commentInput.value.length} / ${COMMENT_MAX}`;
}
commentInput.addEventListener('input', updateCounter);
updateCounter();

function setFieldError(name, message) {
  const box = document.getElementById(`${name}-error`);
  if (!box) return;
  box.textContent = message ?? '';
  box.hidden = !message;
}

function clearErrors() {
  for (const name of FIELD_NAMES) setFieldError(name, '');
}

function setStatus(message, kind = '') {
  statusEl.textContent = message;
  statusEl.className = kind ? `status status--${kind}` : 'status';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearErrors();
  setStatus('');

  const data = new FormData(form);
  const payload = {
    game: data.get('game') ?? '',
    rating: data.get('rating') === null ? null : Number(data.get('rating')),
    recommend: data.get('recommend') ?? '',
    comment: data.get('comment') ?? '',
    author: data.get('author') ?? '',
    website: data.get('website') ?? '',
  };

  const button = form.querySelector('.submit');
  button.disabled = true;

  try {
    const response = await fetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await response.json().catch(() => ({}));

    if (response.status === 201) {
      form.reset();
      updateCounter();
      setStatus('Avis publié. Merci pour votre retour !', 'ok');
      await loadReviews();
    } else if (response.status === 400 && body.errors) {
      let firstInvalid = null;
      for (const [field, message] of Object.entries(body.errors)) {
        setFieldError(field, message);
        if (!firstInvalid) firstInvalid = field;
      }
      setStatus('Il manque quelque chose dans le formulaire.', 'error');
      if (firstInvalid) {
        const field = form.querySelector(`[name="${firstInvalid}"]`);
        if (field) field.focus();
      }
    } else if (response.status === 429) {
      setStatus('Vous avez publié plusieurs avis coup sur coup. Réessayez dans quelques minutes.', 'error');
    } else {
      setStatus(body.error ?? 'Le formulaire n’a pas pu être envoyé. Réessayez.', 'error');
    }
  } catch {
    setStatus('Connexion impossible. Vérifiez votre réseau et réessayez.', 'error');
  } finally {
    button.disabled = false;
  }
});

form.addEventListener('input', (event) => {
  if (event.target && event.target.name) setFieldError(event.target.name, '');
});

loadReviews();
