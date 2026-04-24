import type { AccountsService } from '../accounts/accounts.service';
import type { CarrierRegistry } from '../carriers/carrier-registry.service';
import type { CarrierErrorMapper } from '../carriers/carrier-error.mapper';
import type { WebhooksService } from '../webhooks/webhooks.service';
import type { RateCacheService } from '../rate-cache/rate-cache.service';
import type { UspsAddressResponse } from '../carriers/usps/usps.types';
import { ShipmentsService } from './shipments.service';

/**
 * validateAddress() maps the raw USPS Addresses-v3 envelope into a
 * deliverability-classified response. Each DPVConfirmation value has a
 * distinct status bucket.
 */
function makeSvc(uspsResponse: UspsAddressResponse) {
  const accounts = {
    findActiveByCarrier: jest
      .fn()
      .mockResolvedValue({ id: 'acct-usps', carrier: 'usps' }),
  } as unknown as AccountsService;

  const uspsAdapter = {
    validateAddress: jest.fn().mockResolvedValue(uspsResponse),
  };

  const registry = {
    get: jest.fn().mockReturnValue(uspsAdapter),
  } as unknown as CarrierRegistry;

  const mapper = {} as CarrierErrorMapper;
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
  return { svc, uspsAdapter };
}

const INPUT = {
  streetAddress: '1600 Pennsylvania Ave NW',
  city: 'Washington',
  state: 'DC',
  ZIPCode: '20500',
};

describe('ShipmentsService.validateAddress', () => {
  it('status=valid when DPV=Y and no corrections', async () => {
    const { svc } = makeSvc({
      address: {
        streetAddress: '1600 PENNSYLVANIA AVE NW',
        city: 'WASHINGTON',
        state: 'DC',
        ZIPCode: '20500',
        ZIPPlus4: '0005',
      },
      additionalInfo: {
        DPVConfirmation: 'Y',
        business: 'N',
        vacant: 'N',
        carrierRoute: 'C001',
      },
      corrections: [],
    });
    const res = await svc.validateAddress(INPUT);
    expect(res.status).toBe('valid');
    expect(res.normalized.ZIPPlus4).toBe('0005');
    expect(res.metadata.dpvConfirmation).toBe('Y');
    expect(res.metadata.isBusiness).toBe(false);
    expect(res.carrier).toBe('usps');
  });

  it('status=valid_with_changes when DPV=Y and corrections[] non-empty', async () => {
    const { svc } = makeSvc({
      address: { streetAddress: '1600 PENNSYLVANIA AVE NW', ZIPCode: '20500' },
      additionalInfo: { DPVConfirmation: 'Y' },
      corrections: [{ code: '10', text: 'normalized street abbreviation' }],
    });
    const res = await svc.validateAddress(INPUT);
    expect(res.status).toBe('valid_with_changes');
    expect(res.corrections).toHaveLength(1);
  });

  it('status=missing_unit for DPV=S (secondary unit bad)', async () => {
    const { svc } = makeSvc({
      address: { streetAddress: '123 Main St', ZIPCode: '10001' },
      additionalInfo: { DPVConfirmation: 'S' },
    });
    expect((await svc.validateAddress(INPUT)).status).toBe('missing_unit');
  });

  it('status=missing_unit for DPV=D (secondary unit missing)', async () => {
    const { svc } = makeSvc({
      address: { streetAddress: '123 Main St', ZIPCode: '10001' },
      additionalInfo: { DPVConfirmation: 'D' },
    });
    expect((await svc.validateAddress(INPUT)).status).toBe('missing_unit');
  });

  it('status=undeliverable for DPV=N', async () => {
    const { svc } = makeSvc({
      address: { streetAddress: '999 Nowhere Ln', ZIPCode: '99999' },
      additionalInfo: { DPVConfirmation: 'N' },
    });
    expect((await svc.validateAddress(INPUT)).status).toBe('undeliverable');
  });

  it('status=unknown when USPS returns no DPV code', async () => {
    const { svc } = makeSvc({
      address: { streetAddress: '1 X St', ZIPCode: '10000' },
      // no additionalInfo
    });
    const res = await svc.validateAddress(INPUT);
    expect(res.status).toBe('unknown');
    expect(res.metadata.dpvConfirmation).toBeUndefined();
  });

  it('isBusiness / isVacant booleans derived from Y/N flags', async () => {
    const { svc } = makeSvc({
      address: { streetAddress: '1 Corp Plz', ZIPCode: '10001' },
      additionalInfo: {
        DPVConfirmation: 'Y',
        business: 'Y',
        vacant: 'N',
      },
    });
    const res = await svc.validateAddress(INPUT);
    expect(res.metadata.isBusiness).toBe(true);
    expect(res.metadata.isVacant).toBe(false);
  });

  it('passes input through to the USPS adapter verbatim', async () => {
    const { svc, uspsAdapter } = makeSvc({
      address: {},
      additionalInfo: { DPVConfirmation: 'Y' },
    });
    await svc.validateAddress(INPUT);
    expect(uspsAdapter.validateAddress).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'acct-usps' }),
      INPUT,
    );
  });

  it('throws when no active USPS account is available', async () => {
    const accounts = {
      findActiveByCarrier: jest.fn().mockResolvedValue(null),
    } as unknown as AccountsService;
    const svc = new ShipmentsService(
      {} as never,
      {} as never,
      {} as never,
      accounts,
      {} as CarrierRegistry,
      {} as CarrierErrorMapper,
      { emit: jest.fn() } as unknown as WebhooksService,
      {} as RateCacheService,
    );
    await expect(svc.validateAddress(INPUT)).rejects.toThrow(/USPS 无可用账号/);
  });
});
