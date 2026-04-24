import type { WebSocket } from 'ws';
import { AgentConnectionRegistry } from './agent-connection-registry';
import { AgentDispatcher } from './agent-dispatcher.service';

function pipedSocket(registry: AgentConnectionRegistry, agentId: string) {
  const sent: unknown[] = [];
  const ws = {
    send: (data: unknown) => {
      sent.push(data);
      // Simulate the agent replying asynchronously
      setImmediate(() => {
        const parsed = JSON.parse(data as string);
        if (parsed.type === 'print') {
          registry.routeAck(agentId, {
            type: 'result',
            requestId: parsed.requestId,
            ok: true,
            bytesSent: 123,
          });
        } else if (parsed.type === 'list_printers') {
          registry.routeAck(agentId, {
            type: 'printers',
            requestId: parsed.requestId,
            printers: [{ alias: 'zd420', host: '10.0.0.5', port: 9100 }],
          });
        }
      });
    },
    close: jest.fn(),
  } as unknown as WebSocket;
  return { ws, sent };
}

describe('AgentDispatcher', () => {
  it('dispatchPrint returns PrintResultOk when agent acks success', async () => {
    const reg = new AgentConnectionRegistry();
    const { ws } = pipedSocket(reg, 'a1');
    reg.register('a1', 'wh-1', ws);
    const disp = new AgentDispatcher(reg);

    const res = await disp.dispatchPrint({
      agentId: 'a1',
      printerAlias: 'zd420',
      dataBase64: 'AAAA',
    });
    expect(res).toMatchObject({ type: 'result', ok: true, bytesSent: 123 });
  });

  it('dispatchPrint throws ServiceUnavailable when agent not connected', async () => {
    const reg = new AgentConnectionRegistry();
    const disp = new AgentDispatcher(reg);
    await expect(
      disp.dispatchPrint({ agentId: 'a-missing', printerAlias: 'p', dataBase64: 'x' }),
    ).rejects.toThrow(/not connected/);
  });

  it('dispatchPrint maps error ack to BadRequestException', async () => {
    const reg = new AgentConnectionRegistry();
    const ws = {
      send: (data: unknown) => {
        setImmediate(() => {
          const parsed = JSON.parse(data as string);
          reg.routeAck('a1', {
            type: 'result',
            requestId: parsed.requestId,
            ok: false,
            error: 'printer offline',
            errorCode: 'CONNECT_REFUSED',
          });
        });
      },
      close: jest.fn(),
    } as unknown as WebSocket;
    reg.register('a1', 'wh-1', ws);
    const disp = new AgentDispatcher(reg);

    await expect(
      disp.dispatchPrint({ agentId: 'a1', printerAlias: 'p', dataBase64: 'x' }),
    ).rejects.toThrow(/printer offline.*CONNECT_REFUSED/);
  });

  it('dispatchListPrinters returns printer list from agent', async () => {
    const reg = new AgentConnectionRegistry();
    const { ws } = pipedSocket(reg, 'a1');
    reg.register('a1', 'wh-1', ws);
    const disp = new AgentDispatcher(reg);
    const res = await disp.dispatchListPrinters({ agentId: 'a1' });
    expect(res.printers).toEqual([{ alias: 'zd420', host: '10.0.0.5', port: 9100 }]);
  });
});
