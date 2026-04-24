import { loadConfig } from './config';
import { startServer, NeoPrintServer } from './ws-server';
import { CloudClient } from './cloud-client';
import { sendToPrinter } from './tcp-printer';

const config = loadConfig();
const send = sendToPrinter; // default: real TCP

let localServer: NeoPrintServer | null = null;
let cloudClient: CloudClient | null = null;

if (config.mode === 'local' || config.mode === 'both') {
  localServer = startServer({ config }, (addr) => {
    const port = typeof addr === 'object' ? addr.port : addr;
    // eslint-disable-next-line no-console
    console.log(
      `[neoprint] LOCAL listening on ${config.host}:${port}, printers=${Object.keys(config.printers).length}`,
    );
  });
}

if ((config.mode === 'cloud' || config.mode === 'both') && config.cloud) {
  cloudClient = new CloudClient(config, config.cloud, send, (level, msg) => {
    // eslint-disable-next-line no-console
    console[level === 'error' ? 'error' : 'log'](`[neoprint] ${msg}`);
  });
  cloudClient.start();
  // eslint-disable-next-line no-console
  console.log(`[neoprint] CLOUD mode enabled, upstream=${config.cloud.url}`);
}

const shutdown = async (signal: NodeJS.Signals) => {
  // eslint-disable-next-line no-console
  console.log(`[neoprint] received ${signal}, shutting down`);
  if (cloudClient) cloudClient.stop();
  if (localServer) await localServer.close();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
