import * as dotenv from 'dotenv';

dotenv.config();

export interface PrinterEntry {
  alias: string;
  host: string;
  port: number;
}

export type AgentMode = 'local' | 'cloud' | 'both';

export interface CloudConfig {
  url: string;
  agentKey: string;
  reconnectInitialMs: number;
  reconnectMaxMs: number;
}

export interface NeoPrintConfig {
  mode: AgentMode;
  port: number;
  host: string;
  token: string;
  printers: Record<string, PrinterEntry>;
  printerTimeoutMs: number;
  maxPayloadBytes: number;
  cloud: CloudConfig | null;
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

function parseMode(raw: string | undefined): AgentMode {
  const v = (raw ?? 'local').toLowerCase();
  if (v === 'cloud' || v === 'both') return v;
  return 'local';
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): NeoPrintConfig {
  const mode = parseMode(env.MODE);
  const port = Number(env.PORT ?? 3940);

  // LOCAL mode requires a token (for whoever connects to the local WS).
  // CLOUD-only mode doesn't need it.
  const needsLocalToken = mode === 'local' || mode === 'both';
  const token = env.NEOPRINT_TOKEN ?? '';
  if (needsLocalToken && !token) {
    throw new Error('NEOPRINT_TOKEN is required for local mode (set in .env)');
  }

  let cloud: CloudConfig | null = null;
  if (mode === 'cloud' || mode === 'both') {
    const url = env.TMS_WS_URL ?? '';
    const agentKey = env.TMS_AGENT_KEY ?? '';
    if (!url || !agentKey) {
      throw new Error(
        'cloud mode requires TMS_WS_URL (e.g. wss://tms.example.com/api/agent-ws) and TMS_AGENT_KEY',
      );
    }
    cloud = {
      url,
      agentKey,
      reconnectInitialMs: Number(env.TMS_RECONNECT_INITIAL_MS ?? 1_000),
      reconnectMaxMs: Number(env.TMS_RECONNECT_MAX_MS ?? 60_000),
    };
  }

  return {
    mode,
    port,
    host: env.HOST ?? '127.0.0.1',
    token,
    printers: parsePrinters(env.PRINTERS),
    printerTimeoutMs: Number(env.PRINTER_TIMEOUT_MS ?? 5000),
    maxPayloadBytes: Number(env.MAX_PAYLOAD_BYTES ?? 2_097_152),
    cloud,
  };
}
