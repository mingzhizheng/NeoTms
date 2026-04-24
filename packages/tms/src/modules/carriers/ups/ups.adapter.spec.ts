import nock = require('nock');
import { UpsAdapter } from './ups.adapter';
import { OAuth2TokenCache } from '../oauth2-token-cache.service';
import { CarrierErrorMapper } from '../carrier-error.mapper';
import { AccountsService } from '../../accounts/accounts.service';
import { CarrierAccount } from '../../accounts/entities/carrier-account.entity';
import { UpsCredentials } from '../../../common/types/carrier-credentials.types';

const UPS_BASE = 'https://wwwcie.ups.com';

function makeAccount(): CarrierAccount {
  return {
    id: 'acct-ups-1',
    carrier: 'ups',
    displayName: 'UPS Sandbox',
    accountNo: 'A1B2C3',
    providerType: 'direct',
    isActive: true,
    apiKeyEncrypted: 'irrelevant',
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as CarrierAccount;
}

function buildRateRequest() {
  return {
    account: makeAccount(),
    parcel: { weightLb: 3, lengthIn: 8, widthIn: 6, heightIn: 4 },
    fromAddress: {
      street1: '100 Ship St',
      city: 'Louisville',
      state: 'KY',
      postalCode: '40202',
      country: 'US',
    },
    toAddress: {
      street1: '200 Recv Ave',
      city: 'Chicago',
      state: 'IL',
      postalCode: '60601',
      country: 'US',
    },
  } as Parameters<UpsAdapter['rate']>[0];
}

describe('UpsAdapter', () => {
  let adapter: UpsAdapter;
  let cache: OAuth2TokenCache;
  let mapper: CarrierErrorMapper;
  let accounts: AccountsService;
  const creds: UpsCredentials = { clientId: 'UID', clientSecret: 'USEC', accountNumber: 'A1B2C3' };

  beforeAll(() => {
    nock.disableNetConnect();
  });

  beforeEach(() => {
    process.env.UPS_API_BASE = UPS_BASE;
    cache = new OAuth2TokenCache();
    mapper = new CarrierErrorMapper();
    accounts = {
      decryptCredentials: jest.fn().mockReturnValue(creds),
      decryptApiKey: jest.fn(),
    } as unknown as AccountsService;
    adapter = new UpsAdapter(accounts, cache, mapper);
    nock.cleanAll();
  });

  afterAll(() => {
    nock.enableNetConnect();
    nock.restore();
  });

  it('uses Basic Auth on token endpoint and returns rates', async () => {
    const expectedBasic = Buffer.from('UID:USEC').toString('base64');

    nock(UPS_BASE, {
      reqheaders: { authorization: `Basic ${expectedBasic}` },
    })
      .post('/security/v1/oauth/token')
      .reply(200, { access_token: 'UPS-TKN', expires_in: '14400' });

    nock(UPS_BASE)
      .post('/api/rating/v2409/Shop')
      .reply(200, {
        RateResponse: {
          Response: { ResponseStatus: { Code: '1', Description: 'Success' } },
          RatedShipment: [
            {
              Service: { Code: '03', Description: 'Ground' },
              TotalCharges: { CurrencyCode: 'USD', MonetaryValue: '15.75' },
              GuaranteedDelivery: { BusinessDaysInTransit: '3' },
            },
            {
              Service: { Code: '02', Description: '2nd Day Air' },
              TotalCharges: { CurrencyCode: 'USD', MonetaryValue: '28.40' },
            },
          ],
        },
      });

    const results = await adapter.rate(buildRateRequest());
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      carrier: 'ups',
      carrierAccountId: 'acct-ups-1',
      serviceCode: '03',
      rateAmount: '15.75',
      currency: 'USD',
      deliveryDays: 3,
    });
    expect(results[1].serviceCode).toBe('02');
  });

  it('handles single-object RatedShipment (non-array)', async () => {
    nock(UPS_BASE).post('/security/v1/oauth/token').reply(200, { access_token: 'T', expires_in: '14400' });
    nock(UPS_BASE)
      .post('/api/rating/v2409/Shop')
      .reply(200, {
        RateResponse: {
          RatedShipment: {
            Service: { Code: '03' },
            TotalCharges: { CurrencyCode: 'USD', MonetaryValue: '9.99' },
          },
        },
      });

    const results = await adapter.rate(buildRateRequest());
    expect(results).toHaveLength(1);
    expect(results[0].rateAmount).toBe('9.99');
  });

  it('rejects when credentials are malformed', async () => {
    accounts = {
      decryptCredentials: jest.fn().mockReturnValue({ foo: 'bar' }),
      decryptApiKey: jest.fn(),
    } as unknown as AccountsService;
    adapter = new UpsAdapter(accounts, cache, mapper);
    await expect(adapter.rate(buildRateRequest())).rejects.toThrow(/凭据缺失|格式错误/);
  });

  it('propagates 401 from token endpoint', async () => {
    nock(UPS_BASE).post('/security/v1/oauth/token').reply(401, {
      response: { errors: [{ code: '250003', message: 'Invalid access license' }] },
    });
    await expect(adapter.rate(buildRateRequest())).rejects.toMatchObject({
      response: { status: 401 },
    });
  });

  it('returns empty array when no RatedShipment present', async () => {
    nock(UPS_BASE).post('/security/v1/oauth/token').reply(200, { access_token: 'T', expires_in: '14400' });
    nock(UPS_BASE).post('/api/rating/v2409/Shop').reply(200, { RateResponse: { RatedShipment: [] } });

    const results = await adapter.rate(buildRateRequest());
    expect(results).toEqual([]);
  });

  it('ups extractor maps 250003 code to AUTH (non-axios error shape)', () => {
    const err = { response: { data: { response: { errors: [{ code: '250003', message: 'bad license' }] } } } };
    const mapped = mapper.map('ups', err);
    expect(mapped.errorCode).toBe('AUTH');
  });

  it('ups extractor maps 104xxx codes to INVALID_REQUEST', () => {
    const err = { response: { data: { response: { errors: [{ code: '104001', message: 'missing field' }] } } } };
    const mapped = mapper.map('ups', err);
    expect(mapped.errorCode).toBe('INVALID_REQUEST');
  });

  it('ups extractor maps 95xxx codes to SERVICE_UNAVAILABLE', () => {
    const err = { response: { data: { response: { errors: [{ code: '9500001', message: 'down' }] } } } };
    const mapped = mapper.map('ups', err);
    expect(mapped.errorCode).toBe('SERVICE_UNAVAILABLE');
  });

  it('createShipment returns trackingNo + label Buffer from GraphicImage', async () => {
    nock(UPS_BASE).post('/security/v1/oauth/token').reply(200, { access_token: 'T', expires_in: '14400' });
    nock(UPS_BASE)
      .post('/api/shipments/v2409/ship')
      .reply(200, {
        ShipmentResponse: {
          ShipmentResults: {
            ShipmentIdentificationNumber: '1Z999AA1012345675',
            PackageResults: {
              TrackingNumber: '1Z999AA1012345675',
              ShippingLabel: {
                GraphicImage: Buffer.from('FAKE-UPS-LABEL').toString('base64'),
                ImageFormat: { Code: 'ZPL' },
              },
              ShippingCharges: { CurrencyCode: 'USD', MonetaryValue: '15.75' },
            },
          },
        },
      });

    const req = {
      ...buildRateRequest(),
      serviceCode: '03',
      labelFormat: 'ZPL',
    } as unknown as Parameters<UpsAdapter['createShipment']>[0];
    const result = await adapter.createShipment(req);
    expect(result.trackingNo).toBe('1Z999AA1012345675');
    expect(result.labelFormat).toBe('ZPL');
    expect(Buffer.isBuffer(result.labelData)).toBe(true);
    expect(result.labelData?.toString()).toBe('FAKE-UPS-LABEL');
    expect(result.rateAmount).toBe('15.75');
  });

  it('createShipment maps labelFormat=PDF to UPS GIF (closest browser format)', async () => {
    nock(UPS_BASE).post('/security/v1/oauth/token').reply(200, { access_token: 'T', expires_in: '14400' });
    let sentBody: { ShipmentRequest?: { LabelSpecification?: { LabelImageFormat?: { Code?: string } } } } | undefined;
    nock(UPS_BASE)
      .post('/api/shipments/v2409/ship', (b) => {
        sentBody = b;
        return true;
      })
      .reply(200, {
        ShipmentResponse: {
          ShipmentResults: {
            PackageResults: { TrackingNumber: 'X', ShippingLabel: { GraphicImage: 'YQ==' } },
          },
        },
      });
    const req = {
      ...buildRateRequest(),
      serviceCode: '03',
      labelFormat: 'PDF',
    } as unknown as Parameters<UpsAdapter['createShipment']>[0];
    await adapter.createShipment(req);
    expect(sentBody?.ShipmentRequest?.LabelSpecification?.LabelImageFormat?.Code).toBe('GIF');
  });

  it('createShipment rejects when accountNumber missing', async () => {
    accounts = {
      decryptCredentials: jest.fn().mockReturnValue({ clientId: 'x', clientSecret: 'y' }),
      decryptApiKey: jest.fn(),
    } as unknown as AccountsService;
    adapter = new UpsAdapter(accounts, cache, mapper);
    const req = {
      ...buildRateRequest(),
      serviceCode: '03',
    } as unknown as Parameters<UpsAdapter['createShipment']>[0];
    await expect(adapter.createShipment(req)).rejects.toThrow(/accountNumber/);
  });

  it('track converts UPS YYYYMMDD/HHMMSS activities into TrackingEventDto[]', async () => {
    nock(UPS_BASE).post('/security/v1/oauth/token').reply(200, { access_token: 'T', expires_in: '14400' });
    nock(UPS_BASE)
      .get('/api/track/v1/details/1Z999AA1012345675')
      .reply(200, {
        trackResponse: {
          shipment: [
            {
              package: [
                {
                  trackingNumber: '1Z999AA1012345675',
                  activity: [
                    {
                      gmtDate: '20260424',
                      gmtTime: '143015',
                      status: { code: 'I', description: 'In Transit', type: 'I' },
                      location: { address: { city: 'Louisville', stateProvince: 'KY', country: 'US' } },
                    },
                    {
                      date: '20260423',
                      time: '081200',
                      status: { code: 'M', description: 'Manifest Pickup' },
                      location: { address: { city: 'Atlanta', stateProvince: 'GA', country: 'US' } },
                    },
                  ],
                },
              ],
            },
          ],
        },
      });

    const events = await adapter.track({ account: makeAccount(), trackingNo: '1Z999AA1012345675' });
    expect(events).toHaveLength(2);
    expect(events[0].eventCode).toBe('I');
    expect(events[0].location).toBe('Louisville, KY, US');
    expect(events[0].eventAt.toISOString()).toBe('2026-04-24T14:30:15.000Z');
  });

  it('track returns empty array when activity list is missing', async () => {
    nock(UPS_BASE).post('/security/v1/oauth/token').reply(200, { access_token: 'T', expires_in: '14400' });
    nock(UPS_BASE).get('/api/track/v1/details/EMPTY').reply(200, { trackResponse: { shipment: [] } });
    const events = await adapter.track({ account: makeAccount(), trackingNo: 'EMPTY' });
    expect(events).toEqual([]);
  });

  it('voidShipment still throws NotImplemented (Week 5+)', async () => {
    await expect(
      adapter.voidShipment({ account: makeAccount(), trackingNo: 'TRK2' }),
    ).rejects.toThrow(/Week 3|not implemented/i);
  });
});
