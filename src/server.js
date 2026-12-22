import { createServer } from './app.js';
import { createStore } from './db.js';

const port = Number.parseInt(process.env.PORT ?? '3000', 10);
const store = createStore(process.env.DATABASE_URL);

try {
  await store.init();
} catch (err) {
  console.error('Impossible de préparer la base PostgreSQL :', err.message);
  process.exit(1);
}

const server = createServer({ store });

server.listen(port, '0.0.0.0', () => {
  console.log(`Le Carnet de partie — écoute sur http://0.0.0.0:${port} (base : PostgreSQL)`);
});

function shutdown() {
  server.close(async () => {
    try {
      await store.close();
    } catch {
      /* already closed */
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
