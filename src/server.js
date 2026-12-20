import { createServer } from './app.js';
import { openDb } from './db.js';

const port = Number.parseInt(process.env.PORT ?? '3000', 10);
const databasePath = process.env.DATABASE_PATH ?? 'data/reviews.db';

const db = openDb(databasePath);
const server = createServer({ db });

server.listen(port, '0.0.0.0', () => {
  console.log(`Le Carnet de partie — écoute sur http://0.0.0.0:${port} (base : ${databasePath})`);
});

function shutdown() {
  server.close(() => {
    try {
      db.close();
    } catch {
      /* already closed */
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
