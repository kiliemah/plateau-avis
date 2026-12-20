import test from 'node:test';
import assert from 'node:assert/strict';
import { validateReview } from '../src/validate.js';

const valid = {
  game: '  Les Aventuriers du Rail  ',
  rating: 4,
  recommend: 'oui',
  comment: '  Un classique toujours agréable à ressortir entre amis.  ',
};

test('un avis valide passe et est normalisé', () => {
  const res = validateReview(valid);
  assert.equal(res.ok, true);
  assert.equal(res.value.game, 'Les Aventuriers du Rail');
  assert.equal(res.value.author, 'Anonyme');
  assert.equal(res.value.rating, 4);
  assert.equal(res.value.recommend, 'oui');
  assert.equal(res.value.comment, 'Un classique toujours agréable à ressortir entre amis.');
});

test('le nom du jeu est obligatoire', () => {
  const res = validateReview({ ...valid, game: '   ' });
  assert.equal(res.ok, false);
  assert.match(res.errors.game, /nom du jeu/i);
});

test('la note doit être un entier de 1 à 5', () => {
  for (const bad of [0, 6, 3.5, 'abc', '', null, true]) {
    const res = validateReview({ ...valid, rating: bad });
    assert.equal(res.ok, false, `note refusée: ${String(bad)}`);
    assert.match(res.errors.rating, /note/i);
  }
  for (const good of [1, 5, '3']) {
    const res = validateReview({ ...valid, rating: good });
    assert.equal(res.ok, true, `note acceptée: ${String(good)}`);
  }
});

test('la recommandation doit valoir oui, peut-etre ou non', () => {
  const res = validateReview({ ...valid, recommend: 'bof' });
  assert.equal(res.ok, false);
  assert.ok(res.errors.recommend);
});

test('le commentaire doit contenir au moins 10 caractères', () => {
  const res = validateReview({ ...valid, comment: 'court' });
  assert.equal(res.ok, false);
  assert.match(res.errors.comment, /10/);
});

test('le commentaire est limité à 1500 caractères', () => {
  const res = validateReview({ ...valid, comment: 'a'.repeat(1501) });
  assert.equal(res.ok, false);
  assert.ok(res.errors.comment);
});

test('le prénom est facultatif mais limité à 50 caractères', () => {
  const ok = validateReview({ ...valid, author: '  Camille  ' });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.author, 'Camille');
  const tooLong = validateReview({ ...valid, author: 'b'.repeat(51) });
  assert.equal(tooLong.ok, false);
  assert.ok(tooLong.errors.author);
});

test('le honeypot website est remonté pour être filtré', () => {
  const res = validateReview({ ...valid, website: 'http://spam.example' });
  assert.equal(res.ok, true);
  assert.equal(res.value.honeypot, 'http://spam.example');
});
