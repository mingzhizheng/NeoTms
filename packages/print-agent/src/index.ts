import { loadConfig } from './config';
import { startServer } from './ws-server';

const config = loadConfig();
const server = startServer({ config }, (addr) => {
  const port = typeof addr === 'object' ? addr.port : addr;
  // eslint-disable-next-line no-console
  console.log(
    `[neoprint] listening on ${config.host}:${port}, printers=${Object.keys(config.printers).length}`,
  );
});

const shutdown = async (signal: NodeJS.Signals) => {
  // eslint-disable-next-line no-console
  console.log(`[neoprint] received ${signal}, shutting down`);
  await server.close();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
