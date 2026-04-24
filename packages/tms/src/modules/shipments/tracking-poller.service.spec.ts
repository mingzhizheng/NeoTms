import type { Repository } from 'typeorm';
import { TrackingPollerService } from './tracking-poller.service';
import { Shipment } from './entities/shipment.entity';
import { TrackingEvent } from '../tracking/entities/tracking-event.entity';

function shipment(overrides: Partial<Shipment> = {}): Shipment {
  return {
    id: 'ship-1',
    carrier: 'fedex',
    carrierAccountId: 'acct-1',
    trackingNo: '1Z-TEST',
    status: 'in_transit',
    lastPolledAt: null,
    lastPollStatus: null,
    lastPollError: null,
    ...overrides,
  } as Shipment;
}

function makeShipmentRepo(seed: Shipment[] = []) {
  const storage = [...seed];
  const repo = {
    find: jest.fn(async () => [...storage]),
    update: jest.fn(async (id: string, patch: Partial<Shipment>) => {
      const row = storage.find((s) => s.id === id);
      if (row) Object.assign(row, patch);
      return { affected: row ? 1 : 0 };
    }),
  };
  return { repo: repo as unknown as Repository<Shipment>, storage, fns: repo };
}

function makeTrackingRepo(existing: Array<Partial<TrackingEvent>> = []) {
  const storage: Array<Partial<TrackingEvent>> = [...existing];
  const repo = {
    find: jest.fn(async () => storage.map((e) => ({ ...e }))),
    create: jest.fn((dto: Partial<TrackingEvent>) => ({ ...dto })),
    save: jest.fn(async (rows: Array<Partial<TrackingEvent>>) => {
      storage.push(...rows);
      return rows;
    }),
  };
  return { repo: repo as unknown as Repository<TrackingEvent>, storage, fns: repo };
}

function makeDeps() {
  const accountsService = {
    findActiveByCarrier: jest.fn().mockResolvedValue({ id: 'acct-1', carrier: 'fedex' }),
  };
  const carrierRegistry = {
    get: jest.fn(() => ({
      track: jest.fn().mockResolvedValue([]),
    })),
  };
  const webhooks = {
    emit: jest.fn().mockResolvedValue(undefined),
  };
  return { accountsService, carrierRegistry, webhooks };
}

describe('TrackingPollerService', () => {
  it('returns zeros when no pollable shipments exist', async () => {
    const ship = makeShipmentRepo([]);
    const track = makeTrackingRepo([]);
    const deps = makeDeps();
    const svc = new TrackingPollerService(
      ship.repo,
      track.repo,
      deps.accountsService as never,
      deps.carrierRegistry as never,
      deps.webhooks as never,
    );

    const res = await svc.run({});
    expect(res).toEqual({ picked: 0, ok: 0, errors: 0, newEvents: 0 });
  });

  it('skips shipments with no tracking number and marks them "skipped"', async () => {
    const ship = makeShipmentRepo([shipment({ trackingNo: null })]);
    const track = makeTrackingRepo([]);
    const deps = makeDeps();
    const svc = new TrackingPollerService(
      ship.repo,
      track.repo,
      deps.accountsService as never,
      deps.carrierRegistry as never,
      deps.webhooks as never,
    );

    const res = await svc.run({});
    expect(res.picked).toBe(1);
    expect(res.ok).toBe(1);
    expect(res.newEvents).toBe(0);
    expect(ship.storage[0].lastPollStatus).toBe('skipped');
    expect(ship.storage[0].lastPollError).toMatch(/no tracking number/);
  });

  it('fires webhook only when new events are discovered', async () => {
    const ship = makeShipmentRepo([shipment()]);
    const now = new Date('2026-04-24T10:00:00Z');
    const track = makeTrackingRepo([
      { eventCode: 'picked_up', eventAt: now },
    ]);
    const deps = makeDeps();

    // Carrier returns one known + one new event
    deps.carrierRegistry.get = jest.fn(() => ({
      track: jest.fn().mockResolvedValue([
        { eventCode: 'picked_up', eventAt: now, description: 'Picked up' },
        {
          eventCode: 'in_transit',
          eventAt: new Date('2026-04-24T12:00:00Z'),
          description: 'In transit',
        },
      ]),
    })) as never;

    const svc = new TrackingPollerService(
      ship.repo,
      track.repo,
      deps.accountsService as never,
      deps.carrierRegistry as never,
      deps.webhooks as never,
    );

    const res = await svc.run({});
    expect(res.newEvents).toBe(1); // only the genuinely-new event
    expect(track.storage).toHaveLength(2); // 1 preexisting + 1 new
    expect(deps.webhooks.emit).toHaveBeenCalledTimes(1);
    const [eventName, payload] = deps.webhooks.emit.mock.calls[0];
    expect(eventName).toBe('tracking.updated');
    expect(payload.events).toHaveLength(1);
    expect(payload.events[0].eventCode).toBe('in_transit');
  });

  it('does not fire webhook when no events changed', async () => {
    const now = new Date('2026-04-24T10:00:00Z');
    const ship = makeShipmentRepo([shipment()]);
    const track = makeTrackingRepo([{ eventCode: 'picked_up', eventAt: now }]);
    const deps = makeDeps();
    deps.carrierRegistry.get = jest.fn(() => ({
      track: jest.fn().mockResolvedValue([{ eventCode: 'picked_up', eventAt: now }]),
    })) as never;

    const svc = new TrackingPollerService(
      ship.repo,
      track.repo,
      deps.accountsService as never,
      deps.carrierRegistry as never,
      deps.webhooks as never,
    );

    const res = await svc.run({});
    expect(res.newEvents).toBe(0);
    expect(deps.webhooks.emit).not.toHaveBeenCalled();
    expect(ship.storage[0].lastPollStatus).toBe('ok');
    expect(ship.storage[0].lastPolledAt).toBeInstanceOf(Date);
  });

  it('transitions status to "delivered" when a terminal event arrives', async () => {
    const ship = makeShipmentRepo([shipment({ status: 'in_transit' })]);
    const track = makeTrackingRepo([]);
    const deps = makeDeps();
    deps.carrierRegistry.get = jest.fn(() => ({
      track: jest.fn().mockResolvedValue([
        {
          eventCode: 'delivered',
          eventAt: new Date('2026-04-24T15:00:00Z'),
          description: 'Delivered',
        },
      ]),
    })) as never;

    const svc = new TrackingPollerService(
      ship.repo,
      track.repo,
      deps.accountsService as never,
      deps.carrierRegistry as never,
      deps.webhooks as never,
    );

    await svc.run({});
    expect(ship.storage[0].status).toBe('delivered');
  });

  it('per-shipment errors are isolated and counted', async () => {
    const ship = makeShipmentRepo([shipment({ id: 's1' }), shipment({ id: 's2', trackingNo: '1Z-TWO' })]);
    const track = makeTrackingRepo([]);
    const deps = makeDeps();

    // s1 throws, s2 succeeds
    let call = 0;
    deps.carrierRegistry.get = jest.fn(() => ({
      track: jest.fn(async () => {
        if (call++ === 0) throw new Error('carrier 500');
        return [];
      }),
    })) as never;

    const svc = new TrackingPollerService(
      ship.repo,
      track.repo,
      deps.accountsService as never,
      deps.carrierRegistry as never,
      deps.webhooks as never,
    );

    const res = await svc.run({ concurrency: 1 }); // sequential so `call` is predictable
    expect(res.picked).toBe(2);
    expect(res.ok).toBe(1);
    expect(res.errors).toBe(1);
    const failed = ship.storage.find((s) => s.id === 's1')!;
    expect(failed.lastPollStatus).toBe('error');
    expect(failed.lastPollError).toMatch(/carrier 500/);
  });

  it('skips shipments whose carrier has no active account and marks them "skipped"', async () => {
    const ship = makeShipmentRepo([shipment()]);
    const track = makeTrackingRepo([]);
    const deps = makeDeps();
    deps.accountsService.findActiveByCarrier = jest.fn().mockResolvedValue(null);

    const svc = new TrackingPollerService(
      ship.repo,
      track.repo,
      deps.accountsService as never,
      deps.carrierRegistry as never,
      deps.webhooks as never,
    );
    const res = await svc.run({});
    expect(res.ok).toBe(1);
    expect(ship.storage[0].lastPollStatus).toBe('skipped');
    expect(ship.storage[0].lastPollError).toMatch(/no active account/);
  });
});
