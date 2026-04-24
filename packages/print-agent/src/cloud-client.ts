import { WebSocket, RawData } from 'ws';
import { NeoPrintConfig, CloudConfig } from './config';
import { handleMessage, SendFn } from './ws-server';

/**
 * CLOUD mode: outbound WebSocket client that connects to the TMS
 * `/api/agent-ws` gateway. Agents behind NAT / warehouse LANs cannot be
 * reached by the TMS, so the agent initiates the connection; the TMS then
 * dispatches print / list-printers requests over it.
 *
 * Reconnect strategy: exponential backoff capped at `reconnectMaxMs`.
 */
export class CloudClient {
  private ws: WebSocket | null = null;
  private reconnectDelay: number;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private closed = false;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly cfg: NeoPrintConfig,
    private readonly cloud: CloudConfig,
    private readonly send: SendFn,
    private readonly log: (level: 'info' | 'warn' | 'error', msg: string) => void = console.log.bind(
      console,
    ) as unknown as (level: 'info' | 'warn' | 'error', msg: string) => void,
  ) {
    this.reconnectDelay = cloud.reconnectInitialMs;
  }

  start(): void {
    this.closed = false;
    this.connect();
  }

  stop(): void {
    this.closed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.ws) {
      try {
        this.ws.close(1000, 'agent shutting down');
      } catch {
        /* ignore */
      }
    }
  }

  private connect(): void {
    if (this.closed) return;
    this.log('info', `[cloud] connecting to ${this.cloud.url}`);

    const ws = new WebSocket(this.cloud.url, {
      headers: { 'x-agent-key': this.cloud.agentKey },
      handshakeTimeout: 10_000,
    });
    this.ws = ws;

    ws.on('open', () => {
      this.log('info', '[cloud] connected');
      this.reconnectDelay = this.cloud.reconnectInitialMs;
      this.startHeartbeat();
    });

    ws.on('message', (raw: RawData) => {
      void this.onMessage(raw);
    });

    ws.on('close', (code, reason) => {
      this.log('warn', `[cloud] closed code=${code} reason=${reason.toString('utf8') || '(none)'}`);
      this.stopHeartbeat();
      this.ws = null;
      this.scheduleReconnect();
    });

    ws.on('error', (err) => {
      this.log('warn', `[cloud] ws error: ${err.message}`);
      // 'close' will also fire; reconnect scheduling happens there
    });

    ws.on('ping', () => {
      try {
        ws.pong();
      } catch {
        /* ignore */
      }
    });
  }

  private async onMessage(raw: RawData): Promise<void> {
    const result = await handleMessage(raw, this.cfg, this.send);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(result));
      } catch (err) {
        this.log('warn', `[cloud] failed to send reply: ${(err as Error).message}`);
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.closed) return;
    const delay = this.reconnectDelay;
    this.log('info', `[cloud] reconnect in ${delay}ms`);
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
    this.reconnectDelay = Math.min(delay * 2, this.cloud.reconnectMaxMs);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    // Low-level pings come from server; this is a safety net.
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.ping();
        } catch {
          /* ignore */
        }
      }
    }, 30_000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  // Test helper
  isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }
}
