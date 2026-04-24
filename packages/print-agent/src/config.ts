import * as dotenv from 'dotenv';

dotenv.config();

export interface PrinterEntry {
  alias: string;
  host: string;
  port: number;
}

export interface NeoPrintConfig {
  port: number;
  host: string;
  token: string;
  printers: Record<string, PrinterEntry>;
  printerTimeoutMs: number;
  maxPayloadBytes: number;
}

function parsePrinters(raw: string | undefined): Record<string, PrinterEntry> {
  const out: Record<string, PrinterEntry> = {};
  if (!raw) return out;
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const [alias, hostPort] = trimmed.split('=');
    if (!alias || !hostPort) continue;
    const lastColon = hostPort.lastIndexOf(':');
    if (lastColon < 0) continue;
    const host = hostPort.slice(0, lastColon).trim();
    const port = Number(hostPort.slice(lastColon + 1));
    if (!host || !Number.isFinite(port) || port <= 0) continue;
    out[alias.trim()] = { alias: alias.trim(), host, port };
  }
  return out;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): NeoPrintConfig {
  const port = Number(env.PORT ?? 3940);
  const token = env.NEOPRINT_TOKEN ?? '';
  if (!token) {
    throw new Error('NEOPRINT_TOKEN is required (set in .env)');
  }
  return {
    port,
    host: env.HOST ?? '127.0.0.1',
    token,
    printers: parsePrinters(env.PRINTERS),
    printerTimeoutMs: Number(env.PRINTER_TIMEOUT_MS ?? 5000),
    maxPayloadBytes: Number(env.MAX_PAYLOAD_BYTES ?? 2_097_152),
  };
}
