import { closeDb, ensureDbReady } from './db/pool.js';
import { processOutboxJobs } from './services/integrations.js';
import { logger } from './utils/logger.js';

let running = true;

async function loop() {
  await ensureDbReady();
  logger.info('RouteSphere outbox worker started');
  while (running) {
    try {
      const res = await processOutboxJobs(20);
      if (res.processed > 0) {
        logger.info(res, 'Processed outbox batch');
      }
    } catch (err) {
      logger.error({ err }, 'Outbox worker batch error');
    }
    await new Promise((r) => setTimeout(r, 4000));
  }
  await closeDb();
}

process.on('SIGINT', () => {
  running = false;
});
process.on('SIGTERM', () => {
  running = false;
});

loop().catch((err) => {
  logger.error({ err }, 'Worker crashed');
  process.exit(1);
});
