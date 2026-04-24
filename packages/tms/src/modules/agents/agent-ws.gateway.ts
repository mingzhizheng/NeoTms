import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import * as http from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { OutgoingMessageSchema } from '@neotms/shared-protocol';
import { AgentsService } from './agents.service';
import { AgentConnectionRegistry } from './agent-connection-registry';

/**
 * Raw `ws` server attached to the existing HTTP server upgrade event, listening
 * at `/api/agent-ws`. Authenticates each connection via `x-agent-key` header
 * (or `?key=` query param fallback for environments that strip headers on
 * upgrade, e.g. some reverse proxies).
 */
@Injectable()
export class AgentWsGateway implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AgentWsGateway.name);
  private wss?: WebSocketServer;
  private heartbeatTimer?: NodeJS.Timeout;

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly agents: AgentsService,
    private readonly registry: AgentConnectionRegistry,
  ) {}

  async onModuleInit(): Promise<void> {
    // Some test harnesses bootstrap the module without an HTTP adapter.
    const adapter = this.adapterHost.httpAdapter;
    if (!adapter) return;
    const httpServer: http.Server | undefined = adapter.getHttpServer?.();
    if (!httpServer) {
      this.logger.warn('No HTTP server available; agent-ws gateway not attached');
      return;
    }

    this.wss = new WebSocketServer({ noServer: true });

    httpServer.on('upgrade', (req, socket, head) => {
      const url = req.url ?? '';
      if (!url.startsWith('/api/agent-ws')) return; // not ours

      void this.authenticate(req).then((agentCtx) => {
        if (!agentCtx) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        this.wss!.handleUpgrade(req, socket, head, (ws) => {
          this.wss!.emit('connection', ws, req, agentCtx);
        });
      });
    });

    this.wss.on(
      'connection',
      (
        ws: WebSocket,
        _req: http.IncomingMessage,
        agentCtx: { agentId: string; warehouseId: string },
      ) => this.onConnection(ws, agentCtx),
    );

    // Periodic ping to detect half-open connections.
    this.heartbeatTimer = setInterval(() => this.ping(), 30_000);
    this.logger.log('Agent WebSocket gateway attached at /api/agent-ws');
  }

  async onModuleDestroy(): Promise<void> {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.wss) {
      for (const client of this.wss.clients) {
        try {
          client.close(1001, 'server shutting down');
        } catch {
          /* ignore */
        }
      }
      await new Promise<void>((resolve) => this.wss!.close(() => resolve()));
    }
  }

  private async authenticate(
    req: http.IncomingMessage,
  ): Promise<{ agentId: string; warehouseId: string } | null> {
    const headerKey = req.headers['x-agent-key'];
    let raw: string | undefined = Array.isArray(headerKey) ? headerKey[0] : headerKey;
    if (!raw) {
      // fallback: ?key= query param
      try {
        const u = new URL(req.url ?? '', 'http://placeholder');
        raw = u.searchParams.get('key') ?? undefined;
      } catch {
        /* ignore */
      }
    }
    if (!raw) return null;

    const agent = await this.agents.verify(raw);
    if (!agent) return null;
    return { agentId: agent.id, warehouseId: agent.warehouseId };
  }

  private onConnection(ws: WebSocket, ctx: { agentId: string; warehouseId: string }): void {
    this.logger.log(`Agent connected: ${ctx.agentId} (warehouse=${ctx.warehouseId})`);
    this.registry.register(ctx.agentId, ctx.warehouseId, ws);
    void this.agents.markConnected(ctx.agentId);

    (ws as WebSocket & { isAlive?: boolean }).isAlive = true;
    ws.on('pong', () => {
      (ws as WebSocket & { isAlive?: boolean }).isAlive = true;
      void this.agents.recordHeartbeat(ctx.agentId);
    });

    ws.on('message', (raw) => this.onMessage(ctx.agentId, raw.toString('utf8')));

    ws.on('close', () => {
      this.logger.log(`Agent disconnected: ${ctx.agentId}`);
      this.registry.unregister(ctx.agentId);
      void this.agents.markDisconnected(ctx.agentId);
    });

    ws.on('error', (err) => {
      this.logger.warn(`Agent ${ctx.agentId} ws error: ${err.message}`);
    });
  }

  private onMessage(agentId: string, raw: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.logger.warn(`Agent ${agentId} sent non-JSON message`);
      return;
    }
    const result = OutgoingMessageSchema.safeParse(parsed);
    if (!result.success) {
      this.logger.warn(`Agent ${agentId} sent malformed message: ${result.error.message}`);
      return;
    }
    this.registry.routeAck(agentId, result.data);
  }

  private ping(): void {
    if (!this.wss) return;
    for (const client of this.wss.clients) {
      const aliveClient = client as WebSocket & { isAlive?: boolean };
      if (aliveClient.isAlive === false) {
        try {
          client.terminate();
        } catch {
          /* ignore */
        }
        continue;
      }
      aliveClient.isAlive = false;
      try {
        client.ping();
      } catch {
        /* ignore */
      }
    }
  }
}
