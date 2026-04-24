import * as http from 'http';
import { WebSocketServer, WebSocket, RawData } from 'ws';
import { NeoPrintConfig } from './config';
import { sendToPrinter, TcpSendOptions } from './tcp-printer';
import {
  IncomingMessage,
  NeoPrintErrorCode,
  OutgoingMessage,
  PrintRequest,
  parseIncoming,
} from '@neotms/shared-protocol';

export type SendFn = (opts: TcpSendOptions) => Promise<{ bytesSent: number }>;

export interface WsServerDeps {
  config: NeoPrintConfig;
  sender?: SendFn; // overridable for tests
}

function classifyError(err: unknown): { code: NeoPrintErrorCode; message: string } {
  const e = err as NodeJS.ErrnoException;
  if (e?.code === 'ETIMEDOUT' || /timeout/i.test(e?.message ?? '')) {
    return { code: 'CONNECT_TIMEOUT', message: e?.message ?? 'timeout' };
  }
  if (e?.code === 'ECONNREFUSED') {
    return { code: 'CONNECT_REFUSED', message: 'printer refused connection' };
  }
  if (e?.code === 'ECONNRESET' || e?.code === 'EPIPE') {
    return { code: 'WRITE_FAILED', message: e?.message ?? 'write failed' };
  }
  return {
    code: 'INTERNAL',
    message: err instanceof Error ? err.message : String(err),
  };
}

/**
 * Authentication: the client must supply the shared `NEOPRINT_TOKEN` as
 * a query string parameter on the WebSocket upgrade request.
 */
function isAuthorized(req: http.IncomingMessage, expected: string): boolean {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const provided = url.searchParams.get('token');
  if (!provided || !expected) return false;
  // constant-time compare to avoid trivial timing leak
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < provided.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

export async function handleMessage(
  raw: RawData,
  cfg: NeoPrintConfig,
  send: SendFn,
): Promise<OutgoingMessage> {
  // Zod-backed parse — rejects malformed JSON and shape mismatches in one shot.
  const parseResult = parseIncoming(raw as unknown as Buffer | string);
  if (!parseResult.ok) {
    return {
      type: 'result',
      requestId: 'unknown',
      ok: false,
      errorCode: 'INVALID_MESSAGE',
      error: parseResult.error,
    };
  }
  const parsed: IncomingMessage = parseResult.message;

  if (parsed.type === 'list_printers') {
    return {
      type: 'printers',
      requestId: parsed.requestId,
      printers: Object.values(cfg.printers).map((p) => ({
        alias: p.alias,
        host: p.host,
        port: p.port,
      })),
    };
  }

  return doPrint(parsed, cfg, send);
}

async function doPrint(
  msg: PrintRequest,
  cfg: NeoPrintConfig,
  send: SendFn,
): Promise<OutgoingMessage> {
  const printer = cfg.printers[msg.printer];
  if (!printer) {
    return {
      type: 'result',
      requestId: msg.requestId,
      ok: false,
      errorCode: 'UNKNOWN_PRINTER',
      error: `printer alias not configured: ${msg.printer}`,
    };
  }

  // Estimate decoded size before allocating to short-circuit oversized input.
  const decodedLen = Math.floor((msg.dataBase64.length * 3) / 4);
  if (decodedLen > cfg.maxPayloadBytes) {
    return {
      type: 'result',
      requestId: msg.requestId,
      ok: false,
      errorCode: 'PAYLOAD_TOO_LARGE',
      error: `payload ~${decodedLen}B exceeds cap ${cfg.maxPayloadBytes}`,
    };
  }

  let payload: Buffer;
  try {
    payload = Buffer.from(msg.dataBase64, 'base64');
  } catch (err) {
    return {
      type: 'result',
      requestId: msg.requestId,
      ok: false,
      errorCode: 'INVALID_BASE64',
      error: err instanceof Error ? err.message : String(err),
    };
  }

  if (payload.length === 0) {
    return {
      type: 'result',
      requestId: msg.requestId,
      ok: false,
      errorCode: 'INVALID_BASE64',
      error: 'decoded payload is empty',
    };
  }

  try {
    const result = await send({
      host: printer.host,
      port: printer.port,
      data: payload,
      timeoutMs: cfg.printerTimeoutMs,
    });
    return {
      type: 'result',
      requestId: msg.requestId,
      ok: true,
      bytesSent: result.bytesSent,
    };
  } catch (err) {
    const { code, message } = classifyError(err);
    return {
      type: 'result',
      requestId: msg.requestId,
      ok: false,
      errorCode: code,
      error: message,
    };
  }
}

export interface NeoPrintServer {
  http: http.Server;
  ws: WebSocketServer;
  close(): Promise<void>;
}

export function startServer(
  deps: WsServerDeps,
  onListen?: (addr: string | { port: number }) => void,
): NeoPrintServer {
  const cfg = deps.config;
  const send: SendFn = deps.sender ?? sendToPrinter;

  const httpServer = http.createServer((req, res) => {
    if (req.method === 'GET' && (req.url === '/health' || req.url?.startsWith('/health?'))) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          printers: Object.keys(cfg.printers).length,
        }),
      );
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  });

  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    if (!isAuthorized(req, cfg.token)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws: WebSocket) => {
    ws.on('message', async (raw) => {
      const reply = await handleMessage(raw, cfg, send);
      ws.send(JSON.stringify(reply));
    });
  });

  httpServer.listen(cfg.port, cfg.host, () => {
    const addr = httpServer.address() ?? '?';
    onListen?.(addr as string | { port: number });
  });

  return {
    http: httpServer,
    ws: wss,
    close: () =>
      new Promise<void>((resolve) => {
        wss.clients.forEach((c) => c.close());
        wss.close(() => httpServer.close(() => resolve()));
      }),
  };
}
