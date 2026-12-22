# Le Carnet de partie

Un formulaire public pour noter et commenter les jeux de société, avec le mur des derniers avis et la note moyenne. Application Node.js (HTTP natif, une seule dépendance : `pg`) et base **PostgreSQL** managée sur Railway.

## Ce que l'application fait

- **Publier un avis** : nom du jeu, note de 1 à 5 (jetons), recommandation (oui / peut-être / non), commentaire (10 à 1500 caractères), prénom facultatif.
- **Lire les avis** : les derniers avis dans l'ordre anté-chronologique, note moyenne, bouton « Voir plus d'avis ».
- **Valider côté serveur** : chaque champ est vérifié (longueur, type, valeurs autorisées) ; les erreurs sont renvoyées champ par champ.
- **Anti-abus** : pot de miel invisible (honeypot) + limite de 8 envois par IP toutes les 10 minutes.
- **Accessibilité** : HTML sémantique, labels associés, `fieldset`/`legend`, `role="alert"`, `aria-live`, focus visible, `prefers-reduced-motion` respecté.
- **Sécurité** : en-têtes CSP / `nosniff` / `DENY` / `no-referrer`, requêtes SQL paramétrées (`$1…$6`), échappement par `textContent`, corps limité à 12 Ko.

## Stack

| Élément | Choix |
|---|---|
| Runtime | Node.js ≥ 22.5 (testé sur Node 24 en production, Node 26 en local) |
| Dépendance | `pg` (client PostgreSQL) — rien d'autre |
| Base | **PostgreSQL** managé (service Railway `Postgres`) |
| Front | HTML + CSS + JS vanilla, servis statiquement |
| Déploiement | Railway (`Dockerfile` → `npm ci --omit=dev`, `railway.toml`) |

## Lancer en local

```bash
docker run -d --name plateau-pg -e POSTGRES_PASSWORD=test -e POSTGRES_DB=plateau_test -p 5432:5432 postgres:17-alpine
export DATABASE_URL=postgresql://postgres:test@127.0.0.1:5432/plateau_test
npm install
npm start          # http://localhost:3000 — le schéma est créé au démarrage (CREATE TABLE IF NOT EXISTS)
npm test           # 20 tests ; les 12 tests d'API nécessitent TEST_DATABASE_URL (sinon ils sont ignorés)
```

Variables d'environnement :

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | `3000` | port d'écoute (Railway l'injecte, souvent 8080) |
| `DATABASE_URL` | *(requis)* | chaîne de connexion PostgreSQL — sur Railway : `${{Postgres.DATABASE_URL}}` |
| `TEST_DATABASE_URL` | *(optionnel)* | base utilisée par `npm test` (le schéma est créé et la table tronquée entre les tests) |

## API

| Route | Description |
|---|---|
| `GET /api/health` | `{ "status": "ok" }` — sonde de santé Railway |
| `GET /api/reviews?limit=20&offset=0` | `{ reviews, total, average, limit, offset }` — `limit` borné à 50 |
| `POST /api/reviews` | corps JSON `{ game, rating, recommend, comment, author?, website? }` → `201 { review }` |

Codes d'erreur : `400` (validation, JSON invalide), `413` (corps > 12 Ko), `415` (content-type non JSON), `429` (limite de débit, en-tête `Retry-After`), `405`, `404`, `500`.

## Base de données

Table `reviews` (créée au démarrage par `store.init()`) :

```sql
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
```

Le store (`src/db.js`) expose `init()`, `insertReview(review, createdAtIso)`, `listReviews({ limit, offset })`, `close()` et sérialise `created_at` en ISO-8601.

## Déploiement Railway

- Service applicatif `plateau-avis` (source : dépôt GitHub) + service `Postgres` (image `ghcr.io/railwayapp-templates/postgres-ssl:18`, volume `postgres-volume`).
- `DATABASE_URL` du service app = référence `${{Postgres.DATABASE_URL}}` (réseau privé Railway, pas de proxy public nécessaire).
- `Dockerfile` : `npm ci --omit=dev`, `USER node`, `CMD ["node", "src/server.js"]`.
- `railway.toml` : builder DOCKERFILE, sonde `/api/health`.

```bash
railway up --detach --yes                 # déployer depuis le dossier local
railway ssh -s Postgres -- psql -U postgres -d railway -c "SELECT count(*) FROM reviews;"
```

## Structure

```
├── src/
│   ├── server.js       point d'entrée (PORT, DATABASE_URL, init du schéma, arrêt propre)
│   ├── app.js          routeur HTTP, statique, en-têtes de sécurité
│   ├── db.js           store PostgreSQL (pool pg, requêtes paramétrées)
│   ├── validate.js     validation/normalisation d'un avis
│   └── rate-limit.js   limite de débit en mémoire (fenêtre fixe)
├── public/             index.html, styles.css, app.js, favicon.svg
├── test/               validate.test.js (unitaire), api.test.js (Postgres)
├── Dockerfile
├── railway.toml
└── package.json
```

## Licence

MIT — voir [LICENSE](./LICENSE).
