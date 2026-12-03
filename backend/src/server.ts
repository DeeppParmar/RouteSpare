import { createApp } from './app.js';
import { env } from './config/env.js';
import { closeDb, ensureDbReady } from './db/pool.js';
import { logger } from './utils/logger.js';

async function start() {
  await ensureDbReady();
  const app = createApp();
  const server = app.listen(env.port, () => {
    logger.info({ port: env.port }, 'RouteSphere API listening');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down RouteSphere API');
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  logger.error({ err }, 'Failed to start RouteSphere API');
  process.exit(1);
});
