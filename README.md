# Le Carnet de partie

Un formulaire public pour noter et commenter les jeux de société, avec le mur des derniers avis et la note moyenne. Application Node.js sans aucune dépendance (HTTP natif + SQLite intégré), pensée pour être déployée sur Railway.

## Ce que l'application fait

- **Publier un avis** : nom du jeu, note de 1 à 5 (jetons), recommandation (oui / peut-être / non), commentaire (10 à 1500 caractères), prénom facultatif.
- **Lire les avis** : les derniers avis s'affichent dans l'ordre anté-chronologique, avec la note moyenne et un bouton « Voir plus d'avis ».
- **Valider côté serveur** : chaque champ est vérifié (longueur, type, valeurs autorisées) ; les erreurs sont renvoyées champ par champ et affichées sous les champs concernés.
- **Anti-abus** : pot de miel invisible (honeypot) + limite de 8 envois par IP toutes les 10 minutes.
- **Accessibilité** : HTML sémantique, labels associés, `fieldset`/`legend` pour les groupes de radios, messages d'erreur `role="alert"`, statut `aria-live`, focus visible, `prefers-reduced-motion` respecté.
- **Sécurité** : en-têtes CSP / `nosniff` / `DENY` / `no-referrer`, requêtes SQL paramétrées, échappement par `textContent`, corps limité à 12 Ko.

## Stack

| Élément | Choix |
|---|---|
| Runtime | Node.js ≥ 22.5 (testé sur Node 26) |
| Dépendances | aucune (zéro `npm install`) |
| Base | SQLite via `node:sqlite` (`data/reviews.db` par défaut) |
| Front | HTML + CSS + JS vanilla, servis statiquement |
| Déploiement | Railway (Dockerfile + `railway.toml`) |

## Lancer en local

```bash
npm start          # http://localhost:3000
npm run dev        # rechargement auto (node --watch)
npm test           # 19 tests (node:test)
```

Variables d'environnement :

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | `3000` | port d'écoute (Railway le fournit) |
| `DATABASE_PATH` | `data/reviews.db` | fichier SQLite (mettre `/data/reviews.db` avec un volume) |

## API

| Route | Description |
|---|---|
| `GET /api/health` | `{ "status": "ok" }` — sonde de santé Railway |
| `GET /api/reviews?limit=20&offset=0` | `{ reviews, total, average, limit, offset }` — `limit` borné à 50 |
| `POST /api/reviews` | corps JSON `{ game, rating, recommend, comment, author?, website? }` → `201 { review }` |

Codes d'erreur : `400` (validation, JSON invalide), `413` (corps > 12 Ko), `415` (content-type non JSON), `429` (limite de débit, en-tête `Retry-After`), `405`, `404`, `500`.

## Déploiement Railway

1. Le dépôt est connecté à un service Railway ; `railway.toml` déclare le `Dockerfile` et la sonde `/api/health`.
2. Ajouter un volume monté sur `/data` et définir `DATABASE_PATH=/data/reviews.db` pour conserver les avis entre déploiements.
3. Générer un domaine : `railway domain`.

```bash
railway up                  # déployer depuis le dossier local
railway variables --set "DATABASE_PATH=/data/reviews.db"
railway domain              # domaine *.up.railway.app
```

## Structure

```
├── src/
│   ├── server.js       point d'entrée (PORT, DATABASE_PATH, arrêt propre)
│   ├── app.js          routeur HTTP, statique, en-têtes de sécurité
│   ├── db.js           ouverture SQLite + requêtes paramétrées
│   ├── validate.js     validation/normalisation d'un avis
│   └── rate-limit.js   limite de débit en mémoire (fenêtre fixe)
├── public/
│   ├── index.html      page (formulaire + mur d'avis)
│   ├── styles.css      identité visuelle (jetons, feutre, papier pointillé)
│   ├── app.js          soumission AJAX, rendu des avis, erreurs
│   └── favicon.svg
├── test/
│   ├── validate.test.js
│   └── api.test.js
├── Dockerfile
├── railway.toml
└── package.json
```

## Licence

MIT — voir [LICENSE](./LICENSE).
