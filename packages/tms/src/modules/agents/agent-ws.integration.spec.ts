import * as http from 'http';
import { AddressInfo } from 'net';
import { WebSocket } from 'ws';
import { AgentConnectionRegistry } from './agent-connection-registry';
import { AgentDispatcher } from './agent-dispatcher.service';
import { AgentWsGateway } from './agent-ws.gateway';
import type { AgentsService } from './agents.service';

/**
 * Integration test: stand up the real agent-ws gateway on an ephemeral HTTP
 * server, connect a real `ws` client acting as the NeoPrint agent, dispatch a
 * print request via the AgentDispatcher, and assert the round-trip.
 */
describe('AgentWsGateway (integration)', () => {
  let server: http.Server;
  let port: number;
  let gateway: AgentWsGateway;
  let registry: AgentConnectionRegistry;
  let dispatcher: AgentDispatcher;
  let agentsServiceStub: AgentsService;

  beforeEach(async () => {
    server = http.createServer((_req, res) => {
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;

    registry = new AgentConnectionRegistry();
    dispatcher = new AgentDispatcher(registry);

    agentsServiceStub = {
      verify: async (raw: string) =>
        raw === 'ntms_agent_VALID'
          ? { id: 'agent-1', warehouseId: 'wh-1', isActive: true }
          : null,
      markConnected: async () => undefined,
      markDisconnected: async () => undefined,
      recordHeartbeat: async () => undefined,
    } as unknown as AgentsService;

    const adapterHost = {
      httpAdapter: { getHttpServer: () => server },
    } as { httpAdapter: { getHttpServer: () => http.Server } };

    gateway = new AgentWsGateway(
      adapterHost as unknown as ConstructorParameters<typeof AgentWsGateway>[0],
      agentsServiceStub,
      registry,
    );
    await gateway.onModuleInit();
  });

  afterEach(async () => {
    await gateway.onModuleDestroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('rejects agent connection without valid key', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/agent-ws`, {
      headers: { 'x-agent-key': 'ntms_agent_BAD' },
    });
    await expect(
      new Promise((_res, rej) => {
        ws.on('unexpected-response', (_req, res) => rej(new Error(`HTTP ${res.statusCode}`)));
        ws.on('error', rej);
        ws.on('open', () => rej(new Error('should not have opened')));
      }),
    ).rejects.toThrow(/401|Unauthorized|Unexpected/);
  });

  it('accepts agent connection and round-trips a print request', async () => {
    const agent = new WebSocket(`ws://127.0.0.1:${port}/api/agent-ws`, {
      headers: { 'x-agent-key': 'ntms_agent_VALID' },
    });

    await new Promise<void>((resolve, reject) => {
      agent.on('open', resolve);
      agent.on('error', reject);
    });

    // Agent acts as a well-behaved NeoPrint: on receiving a print request,
    // it replies with a successful result carrying the same requestId.
    agent.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      if (msg.type === 'print') {
        agent.send(
          JSON.stringify({
            type: 'result',
            requestId: msg.requestId,
            ok: true,
            bytesSent: 1024,
          }),
        );
      }
    });

    // Give the server a tick to register the connection.
    await new Promise((r) => setTimeout(r, 50));

    const res = await dispatcher.dispatchPrint({
      agentId: 'agent-1',
      printerAlias: 'zd420',
      dataBase64: Buffer.from('^XA^FO0,0^FDhello^FS^XZ').toString('base64'),
      timeoutMs: 2_000,
    });

    expect(res).toMatchObject({ type: 'result', ok: true, bytesSent: 1024 });

    agent.close();
  });

  it('surfaces agent error acks as BadRequest to callers', async () => {
    const agent = new WebSocket(`ws://127.0.0.1:${port}/api/agent-ws`, {
      headers: { 'x-agent-key': 'ntms_agent_VALID' },
    });
    await new Promise<void>((resolve, reject) => {
      agent.on('open', resolve);
      agent.on('error', reject);
    });

    agent.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8'));
      if (msg.type === 'print') {
        agent.send(
          JSON.stringify({
            type: 'result',
            requestId: msg.requestId,
            ok: false,
            error: 'printer unreachable',
            errorCode: 'CONNECT_TIMEOUT',
          }),
        );
      }
    });

    await new Promise((r) => setTimeout(r, 50));

    await expect(
      dispatcher.dispatchPrint({
        agentId: 'agent-1',
        printerAlias: 'zd420',
        dataBase64: 'AA==',
        timeoutMs: 2_000,
      }),
    ).rejects.toThrow(/printer unreachable.*CONNECT_TIMEOUT/);

    agent.close();
  });

  it('handshake fallback via ?key= query param', async () => {
    const agent = new WebSocket(`ws://127.0.0.1:${port}/api/agent-ws?key=ntms_agent_VALID`);
    await new Promise<void>((resolve, reject) => {
      agent.on('open', resolve);
      agent.on('error', reject);
    });
    // Reaching 'open' means upgrade succeeded → auth accepted the query param
    expect(agent.readyState).toBe(WebSocket.OPEN);
    agent.close();
  });
});
