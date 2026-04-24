import type { WebSocket } from 'ws';
import { AgentConnectionRegistry } from './agent-connection-registry';

function fakeSocket() {
  const sent: unknown[] = [];
  return {
    sent,
    ws: {
      send: (data: unknown) => sent.push(data),
      close: jest.fn(),
    } as unknown as WebSocket,
  };
}

describe('AgentConnectionRegistry', () => {
  it('register / get / unregister basic lifecycle', () => {
    const r = new AgentConnectionRegistry();
    const { ws } = fakeSocket();
    r.register('a1', 'wh-1', ws);
    expect(r.get('a1')?.warehouseId).toBe('wh-1');
    r.unregister('a1');
    expect(r.get('a1')).toBeNull();
  });

  it('replacing a connection closes the old socket', () => {
    const r = new AgentConnectionRegistry();
    const a = fakeSocket();
    const b = fakeSocket();
    r.register('a1', 'wh-1', a.ws);
    r.register('a1', 'wh-1', b.ws);
    expect(a.ws.close).toHaveBeenCalled();
    expect(r.get('a1')?.connectedAt).toBeInstanceOf(Date);
  });

  it('waitForAck resolves when routeAck fires with matching requestId', async () => {
    const r = new AgentConnectionRegistry();
    const { ws } = fakeSocket();
    r.register('a1', 'wh-1', ws);

    const pending = r.waitForAck('a1', 'req-1', 5_000);
    r.routeAck('a1', {
      type: 'result',
      requestId: 'req-1',
      ok: true,
      bytesSent: 42,
    });
    const ack = await pending;
    expect(ack).toMatchObject({ type: 'result', ok: true, bytesSent: 42 });
  });

  it('waitForAck rejects on timeout', async () => {
    const r = new AgentConnectionRegistry();
    const { ws } = fakeSocket();
    r.register('a1', 'wh-1', ws);
    await expect(r.waitForAck('a1', 'req-x', 50)).rejects.toThrow(/timeout/);
  });

  it('waitForAck rejects immediately if agent not connected', async () => {
    const r = new AgentConnectionRegistry();
    await expect(r.waitForAck('a1', 'req-1', 1_000)).rejects.toThrow(/not connected/);
  });

  it('unregister rejects pending requests', async () => {
    const r = new AgentConnectionRegistry();
    const { ws } = fakeSocket();
    r.register('a1', 'wh-1', ws);
    const pending = r.waitForAck('a1', 'req-1', 5_000);
    r.unregister('a1');
    await expect(pending).rejects.toThrow(/closed/);
  });

  it('routeAck with unknown requestId returns false (dropped)', () => {
    const r = new AgentConnectionRegistry();
    const { ws } = fakeSocket();
    r.register('a1', 'wh-1', ws);
    const routed = r.routeAck('a1', {
      type: 'result',
      requestId: 'not-expected',
      ok: true,
      bytesSent: 0,
    });
    expect(routed).toBe(false);
  });
});
