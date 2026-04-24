import { ShipmentsService } from './shipments.service';
import { RatesDto } from './dto/rates.dto';
import { AccountsService } from '../accounts/accounts.service';
import { CarrierRegistry } from '../carriers/carrier-registry.service';
import { CarrierErrorMapper } from '../carriers/carrier-error.mapper';
import { CarrierErrorCode } from '../../common/types/carrier-error.types';
import type { CarrierAccount, CarrierCode } from '../accounts/entities/carrier-account.entity';
import { WebhooksService } from '../webhooks/webhooks.service';

function account(id: string, carrier: CarrierCode): CarrierAccount {
  return {
    id,
    carrier,
    displayName: `${carrier}-${id}`,
    accountNo: null,
    providerType: 'direct',
    isActive: true,
    apiKeyEncrypted: 'x',
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as CarrierAccount;
}

describe('ShipmentsService.ratesMulti', () => {
  let svc: ShipmentsService;
  let accounts: jest.Mocked<AccountsService>;
  let registry: jest.Mocked<CarrierRegistry>;
  let mapper: jest.Mocked<CarrierErrorMapper>;
  let quoteRepoSave: jest.Mock;

  const baseDto: RatesDto = {
    parcel: { weightLb: 2, lengthIn: 5, widthIn: 4, heightIn: 3 } as RatesDto['parcel'],
    fromAddress: { postalCode: '10001', country: 'US' } as RatesDto['fromAddress'],
    toAddress: { postalCode: '90001', country: 'US' } as RatesDto['toAddress'],
  };

  beforeEach(() => {
    accounts = {
      findAllActiveByCarrier: jest.fn(),
    } as unknown as jest.Mocked<AccountsService>;

    registry = {
      get: jest.fn(),
      listImplemented: jest.fn(),
    } as unknown as jest.Mocked<CarrierRegistry>;

    mapper = {
      map: jest.fn().mockImplementation((_c, err) => ({
        errorCode: CarrierErrorCode.UNKNOWN,
        errorMessage: (err as Error).message,
      })),
    } as unknown as jest.Mocked<CarrierErrorMapper>;

    quoteRepoSave = jest.fn().mockResolvedValue(undefined);

    const webhooks = {
      emit: jest.fn().mockResolvedValue(undefined),
    } as unknown as WebhooksService;

    const rateCache = {
      buildKey: jest.fn(() => 'deadbeef'),
      get: jest.fn().mockResolvedValue(null), // default: always miss
      set: jest.fn().mockResolvedValue(undefined),
    };

    svc = new ShipmentsService(
      { save: jest.fn(), create: jest.fn(), findOne: jest.fn() } as never,
      { save: quoteRepoSave, create: (x: unknown) => x } as never,
      { save: jest.fn(), create: jest.fn() } as never,
      accounts as unknown as AccountsService,
      registry as unknown as CarrierRegistry,
      mapper as unknown as CarrierErrorMapper,
      webhooks,
      rateCache as never,
    );
  });

  it('defaults carriers to registry.listImplemented() when omitted', async () => {
    registry.listImplemented.mockReturnValue(['fedex']);
    accounts.findAllActiveByCarrier.mockResolvedValue([account('f1', 'fedex')]);
    registry.get.mockReturnValue({
      code: 'fedex',
      rate: jest.fn().mockResolvedValue([
        {
          carrier: 'fedex',
          carrierAccountId: 'f1',
          serviceCode: 'GROUND',
          rateAmount: '10.00',
          currency: 'USD',
          raw: {},
        },
      ]),
    } as never);

    const res = await svc.ratesMulti(baseDto);
    expect(registry.listImplemented).toHaveBeenCalled();
    expect(res.rates).toHaveLength(1);
    expect(res.errors).toEqual([]);
  });

  it('sorts rates by price ascending across multiple carriers', async () => {
    registry.listImplemented.mockReturnValue(['fedex', 'ups']);
    accounts.findAllActiveByCarrier
      .mockResolvedValueOnce([account('f1', 'fedex')])
      .mockResolvedValueOnce([account('u1', 'ups')]);

    registry.get
      .mockReturnValueOnce({
        rate: jest.fn().mockResolvedValue([
          {
            carrier: 'fedex',
            carrierAccountId: 'f1',
            serviceCode: 'GROUND',
            rateAmount: '15.50',
            currency: 'USD',
            raw: {},
          },
        ]),
      } as never)
      .mockReturnValueOnce({
        rate: jest.fn().mockResolvedValue([
          {
            carrier: 'ups',
            carrierAccountId: 'u1',
            serviceCode: '03',
            rateAmount: '9.99',
            currency: 'USD',
            raw: {},
          },
          {
            carrier: 'ups',
            carrierAccountId: 'u1',
            serviceCode: '02',
            rateAmount: '22.00',
            currency: 'USD',
            raw: {},
          },
        ]),
      } as never);

    const res = await svc.ratesMulti({ ...baseDto, carriers: ['fedex', 'ups'] });
    expect(res.rates.map((r) => r.rateAmount)).toEqual(['9.99', '15.50', '22.00']);
  });

  it('captures per-account failures in errors[] with mapped error code', async () => {
    registry.listImplemented.mockReturnValue(['fedex']);
    accounts.findAllActiveByCarrier.mockResolvedValue([account('f1', 'fedex')]);
    registry.get.mockReturnValue({
      rate: jest.fn().mockRejectedValue(new Error('auth failed')),
    } as never);

    mapper.map.mockReturnValue({
      errorCode: CarrierErrorCode.AUTH,
      errorMessage: 'auth failed',
    });

    const res = await svc.ratesMulti({ ...baseDto, carriers: ['fedex'] });
    expect(res.rates).toEqual([]);
    expect(res.errors).toEqual([
      {
        carrier: 'fedex',
        carrierAccountId: 'f1',
        errorCode: CarrierErrorCode.AUTH,
        errorMessage: 'auth failed',
      },
    ]);
  });

  it('adds NO_ACCOUNT error when carrier has zero active accounts', async () => {
    accounts.findAllActiveByCarrier.mockResolvedValue([]);
    const res = await svc.ratesMulti({ ...baseDto, carriers: ['usps'] });
    expect(res.rates).toEqual([]);
    expect(res.errors[0]).toMatchObject({ carrier: 'usps', errorCode: 'NO_ACCOUNT' });
  });

  it('moves non-numeric rateAmount into errors[] instead of sorting NaN', async () => {
    registry.listImplemented.mockReturnValue(['fedex']);
    accounts.findAllActiveByCarrier.mockResolvedValue([account('f1', 'fedex')]);
    registry.get.mockReturnValue({
      rate: jest.fn().mockResolvedValue([
        {
          carrier: 'fedex',
          carrierAccountId: 'f1',
          serviceCode: 'GROUND',
          rateAmount: '10.00',
          currency: 'USD',
          raw: {},
        },
        {
          carrier: 'fedex',
          carrierAccountId: 'f1',
          serviceCode: 'BROKEN',
          rateAmount: 'N/A',
          currency: 'USD',
          raw: {},
        },
      ]),
    } as never);

    const res = await svc.ratesMulti({ ...baseDto, carriers: ['fedex'] });
    expect(res.rates).toHaveLength(1);
    expect(res.rates[0].serviceCode).toBe('GROUND');
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].errorCode).toBe(CarrierErrorCode.INVALID_REQUEST);
    expect(res.errors[0].errorMessage).toMatch(/N\/A|BROKEN/);
  });

  it('returns partial success when one carrier succeeds and another fails', async () => {
    accounts.findAllActiveByCarrier
      .mockResolvedValueOnce([account('f1', 'fedex')])
      .mockResolvedValueOnce([account('u1', 'ups')]);

    registry.get
      .mockReturnValueOnce({
        rate: jest.fn().mockResolvedValue([
          {
            carrier: 'fedex',
            carrierAccountId: 'f1',
            serviceCode: 'GROUND',
            rateAmount: '14.00',
            currency: 'USD',
            raw: {},
          },
        ]),
      } as never)
      .mockReturnValueOnce({
        rate: jest.fn().mockRejectedValue(new Error('timeout')),
      } as never);

    mapper.map.mockReturnValue({
      errorCode: CarrierErrorCode.TIMEOUT,
      errorMessage: 'timeout',
    });

    const res = await svc.ratesMulti({ ...baseDto, carriers: ['fedex', 'ups'] });
    expect(res.rates).toHaveLength(1);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0].carrier).toBe('ups');
    expect(quoteRepoSave).toHaveBeenCalled();
  });
});
