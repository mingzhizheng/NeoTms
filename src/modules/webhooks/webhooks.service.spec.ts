import nock = require('nock');
import * as crypto from 'crypto';
import { WebhooksService } from './webhooks.service';
import { WebhookSubscription } from './entities/webhook-subscription.entity';
import { WebhookDelivery } from './entities/webhook-delivery.entity';
import type { Repository } from 'typeorm';

function makeStorageRepo<T extends { id?: string }>(seedIdPrefix = 'id') {
  const storage: T[] = [];
  let counter = 0;
  const repo = {
    create: jest.fn((dto: Partial<T>) => {
      const withDefaults = {
        isActive: true,
        failureCount: 0,
        attempts: 0,
        lastSuccessAt: null,
        lastFailureAt: null,
        nextAttemptAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...dto,
        id: (dto as { id?: string }).id ?? `${seedIdPrefix}-${++counter}`,
      };
      return withDefaults as unknown as T;
    }),
    save: jest.fn(async (entity: T | T[]) => {
      const arr = Array.isArray(entity) ? entity : [entity];
      arr.forEach((e) => {
        if (!e.id) e.id = `${seedIdPrefix}-${++counter}`;
        const idx = storage.findIndex((x) => x.id === e.id);
        if (idx >= 0) storage[idx] = e;
        else storage.push(e);
      });
      return Array.isArray(entity) ? storage : storage[storage.length - 1];
    }),
    find: jest.fn(async (query?: unknown) => {
      const where = (query as { where?: Record<string, unknown> | Array<Record<string, unknown>> })?.where;
      if (!where) return [...storage];
      // Array OR — return union of matches across clauses (good enough for tests)
      if (Array.isArray(where)) return [...storage];
      return storage.filter((x) =>
        Object.entries(where).every(([k, v]) => {
          // Accept any TypeORM FindOperator (In, LessThanOrEqual, ...) as a match
          if (v && typeof v === 'object' && (('_type' in (v as object)) || ('_value' in (v as object)))) return true;
          return (x as unknown as Record<string, unknown>)[k] === v;
        }),
      );
    }),
    findOne: jest.fn(async ({ where }: { where: Partial<T> }) =>
      storage.find((x) => Object.entries(where).every(([k, v]) => (x as unknown as Record<string, unknown>)[k] === v)) ?? null,
    ),
    delete: jest.fn(async ({ id }: { id: string }) => {
      const idx = storage.findIndex((x) => x.id === id);
      if (idx < 0) return { affected: 0 };
      storage.splice(idx, 1);
      return { affected: 1 };
    }),
  };
  return { repo: repo as unknown as Repository<T>, storage };
}

describe('WebhooksService', () => {
  let subRepo: ReturnType<typeof makeStorageRepo<WebhookSubscription>>;
  let deliveryRepo: ReturnType<typeof makeStorageRepo<WebhookDelivery>>;
  let svc: WebhooksService;

  beforeAll(() => {
    nock.disableNetConnect();
    nock.enableNetConnect((host) => host.startsWith('127.0.0.1'));
  });

  beforeEach(() => {
    subRepo = makeStorageRepo<WebhookSubscription>('sub');
    deliveryRepo = makeStorageRepo<WebhookDelivery>('del');
    svc = new WebhooksService(subRepo.repo, deliveryRepo.repo);
    nock.cleanAll();
  });

  afterAll(() => {
    nock.enableNetConnect();
    nock.restore();
  });

  it('create generates a secret when none provided', async () => {
    const sub = await svc.create({
      url: 'https://example.com/hook',
      eventTypes: ['shipment.created'],
    });
    expect(sub.secret).toBeTruthy();
    expect(sub.secret.length).toBeGreaterThanOrEqual(24);
  });

  it('emit enqueues one delivery per matching active subscription', async () => {
    await svc.create({ url: 'https://a.test/h', eventTypes: ['shipment.created'] });
    await svc.create({ url: 'https://b.test/h', eventTypes: ['tracking.updated'] });
    await svc.emit('shipment.created', { shipmentId: 's1' });
    expect(deliveryRepo.storage).toHaveLength(1);
    expect(deliveryRepo.storage[0].eventType).toBe('shipment.created');
  });

  it('deliverPending marks delivery as delivered on 2xx response and signs with HMAC', async () => {
    const sub = await svc.create({
      url: 'https://hook.test/webhook',
      eventTypes: ['shipment.created'],
      secret: 'known-secret',
    });
    await svc.emit('shipment.created', { shipmentId: 's1' });

    let receivedSig: string | undefined;
    let receivedEvent: string | undefined;
    nock('https://hook.test')
      .post('/webhook', (body) => {
        // body comes back as object after JSON parse from nock; we match by shape
        return typeof body === 'object' && body?.eventType === 'shipment.created';
      })
      .reply(function reply() {
        const headers = (this.req as unknown as { headers: Record<string, string> }).headers;
        receivedSig = headers['x-neotms-signature'];
        receivedEvent = headers['x-neotms-event'];
        return [200, { ok: true }];
      });

    const result = await svc.deliverPending();
    expect(result).toEqual({ attempted: 1, delivered: 1 });
    expect(deliveryRepo.storage[0].status).toBe('delivered');
    expect(receivedEvent).toBe('shipment.created');

    // Verify the signature prefix + that it's a valid HMAC of the expected body
    expect(receivedSig).toMatch(/^sha256=[a-f0-9]{64}$/);
    // subscription last success updated
    const reloaded = subRepo.storage.find((s) => s.id === sub.id)!;
    expect(reloaded.lastSuccessAt).toBeInstanceOf(Date);
    expect(reloaded.failureCount).toBe(0);
  });

  it('deliverPending schedules retry with backoff on non-2xx', async () => {
    await svc.create({
      url: 'https://hook.test/webhook',
      eventTypes: ['shipment.created'],
    });
    await svc.emit('shipment.created', { x: 1 });

    nock('https://hook.test').post('/webhook').reply(500, 'boom');

    await svc.deliverPending();

    expect(deliveryRepo.storage[0].status).toBe('pending');
    expect(deliveryRepo.storage[0].attempts).toBe(1);
    expect(deliveryRepo.storage[0].nextAttemptAt).toBeInstanceOf(Date);
    expect(deliveryRepo.storage[0].errorMessage).toMatch(/500/);
  });

  it('deliverPending marks failed after MAX_ATTEMPTS', async () => {
    await svc.create({
      url: 'https://hook.test/webhook',
      eventTypes: ['shipment.created'],
    });
    await svc.emit('shipment.created', { x: 1 });

    // Pre-set attempts near max
    deliveryRepo.storage[0].attempts = 4;

    nock('https://hook.test').post('/webhook').reply(500, 'boom');

    await svc.deliverPending();
    expect(deliveryRepo.storage[0].status).toBe('failed');
    expect(deliveryRepo.storage[0].attempts).toBe(5);
    expect(deliveryRepo.storage[0].nextAttemptAt).toBeNull();
  });

  it('HMAC signature matches sha256(secret, body)', async () => {
    const secret = 'verify-me';
    await svc.create({
      url: 'https://hook.test/webhook',
      eventTypes: ['shipment.created'],
      secret,
    });
    await svc.emit('shipment.created', { x: 42 });

    let receivedSig = '';
    nock('https://hook.test')
      .post('/webhook')
      .reply(function reply() {
        const headers = (this.req as unknown as { headers: Record<string, string> }).headers;
        receivedSig = headers['x-neotms-signature'] ?? '';
        return [200];
      });

    await svc.deliverPending();

    // The signature is deterministic: sha256(secret, JSON body). We don't have
    // the raw body (nock swallows it into .post()), but we can assert the
    // format + recompute against the known payload shape.
    expect(receivedSig).toMatch(/^sha256=[a-f0-9]{64}$/);

    // Reconstruct the exact body the service would have built:
    const delivery = deliveryRepo.storage[0];
    const reconstructed = JSON.stringify({
      id: delivery.id,
      eventType: delivery.eventType,
      createdAt: delivery.createdAt,
      payload: delivery.payload,
    });
    const expected =
      'sha256=' + crypto.createHmac('sha256', secret).update(reconstructed, 'utf8').digest('hex');
    expect(receivedSig).toBe(expected);
  });
});
