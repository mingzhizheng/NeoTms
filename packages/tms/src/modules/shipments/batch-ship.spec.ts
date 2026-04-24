import type { AccountsService } from '../accounts/accounts.service';
import type { CarrierRegistry } from '../carriers/carrier-registry.service';
import type { CarrierErrorMapper } from '../carriers/carrier-error.mapper';
import type { WebhooksService } from '../webhooks/webhooks.service';
import type { RateCacheService } from '../rate-cache/rate-cache.service';
import { ShipmentsService } from './shipments.service';
import type { CreateShipmentBodyDto } from './dto/create-shipment.dto';

function baseItem(overrides: Partial<CreateShipmentBodyDto> = {}): CreateShipmentBodyDto {
  return {
    carrier: 'fedex',
    serviceCode: 'FEDEX_GROUND',
    externalOrderId: 'order-x',
    parcel: { weightLb: 2, lengthIn: 6, widthIn: 4, heightIn: 2 },
    fromAddress: {
      name: 'Warehouse',
      street1: '1 a',
      city: 'Memphis',
      state: 'TN',
      postalCode: '38116',
      country: 'US',
    },
    toAddress: {
      name: 'Customer',
      street1: '2 b',
      city: 'Dallas',
      state: 'TX',
      postalCode: '75201',
      country: 'US',
    },
    ...overrides,
  } as CreateShipmentBodyDto;
}

function makeSvcWithCreateStub(stub: (item: CreateShipmentBodyDto, i: number) => Promise<unknown>) {
  const accounts = {} as AccountsService;
  const registry = {} as CarrierRegistry;
  const mapper = {
    map: jest.fn((_carrier, err: Error) => ({
      errorCode: 'UNKNOWN',
      errorMessage: err.message,
    })),
  } as unknown as CarrierErrorMapper;
  const webhooks = { emit: jest.fn() } as unknown as WebhooksService;
  const rateCache = {} as RateCacheService;

  const svc = new ShipmentsService(
    {} as never,
    {} as never,
    {} as never,
    accounts,
    registry,
    mapper,
    webhooks,
    rateCache,
  );
  let call = 0;
  (svc as unknown as { createShipment: typeof stub }).createShipment = jest.fn(
    (item: CreateShipmentBodyDto) => stub(item, call++),
  ) as never;
  return svc;
}

describe('ShipmentsService.batchShip', () => {
  it('returns total/successes/failures counts matching per-item outcomes', async () => {
    const svc = makeSvcWithCreateStub(async (_item, i) => {
      if (i === 1) throw new Error('carrier timeout');
      return {
        id: `ship-${i}`,
        trackingNo: `TRK-${i}`,
        carrier: 'fedex',
        serviceCode: 'FEDEX_GROUND',
        rateAmount: '12.00',
        currency: 'USD',
      };
    });
    const result = await svc.batchShip(
      [baseItem({ externalOrderId: 'o-0' }), baseItem({ externalOrderId: 'o-1' }), baseItem({ externalOrderId: 'o-2' })],
      2,
    );
    expect(result.total).toBe(3);
    expect(result.successes).toBe(2);
    expect(result.failures).toBe(1);
  });

  it('preserves input order in results[] regardless of concurrency', async () => {
    const durations = [30, 5, 20, 10];
    const svc = makeSvcWithCreateStub(async (item, i) => {
      await new Promise((r) => setTimeout(r, durations[i]));
      return {
        id: `s-${i}`,
        trackingNo: `T-${i}`,
        carrier: 'fedex',
        serviceCode: 'X',
        rateAmount: '1',
        currency: 'USD',
      };
    });
    const items = durations.map((_, i) => baseItem({ externalOrderId: `o-${i}` }));
    const result = await svc.batchShip(items, 3);
    expect(result.results.map((r) => r.index)).toEqual([0, 1, 2, 3]);
    expect(result.results.map((r) => r.externalOrderId)).toEqual([
      'o-0',
      'o-1',
      'o-2',
      'o-3',
    ]);
  });

  it('failed items carry index + carrier + mapped errorCode + errorMessage', async () => {
    const svc = makeSvcWithCreateStub(async () => {
      throw new Error('provider auth failed');
    });
    const result = await svc.batchShip(
      [baseItem({ carrier: 'ups' })],
      1,
    );
    expect(result.failures).toBe(1);
    const failed = result.results[0];
    expect(failed.success).toBe(false);
    expect(failed.carrier).toBe('ups');
    expect(failed.errorCode).toBe('UNKNOWN');
    expect(failed.errorMessage).toMatch(/provider auth failed/);
  });

  it('caps concurrency so peak in-flight never exceeds requested value', async () => {
    let inFlight = 0;
    let peak = 0;
    const svc = makeSvcWithCreateStub(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight--;
      return {
        id: 's',
        trackingNo: 't',
        carrier: 'fedex',
        serviceCode: 'X',
        rateAmount: '1',
        currency: 'USD',
      };
    });
    await svc.batchShip(
      Array.from({ length: 12 }, (_, i) => baseItem({ externalOrderId: `o-${i}` })),
      3,
    );
    expect(peak).toBeLessThanOrEqual(3);
  });
});
