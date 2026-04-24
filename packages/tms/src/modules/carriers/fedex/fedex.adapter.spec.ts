import nock = require('nock');
import { FedexAdapter } from './fedex.adapter';
import { OAuth2TokenCache } from '../oauth2-token-cache.service';
import { CarrierErrorMapper } from '../carrier-error.mapper';
import { CarrierErrorCode } from '../../../common/types/carrier-error.types';
import { AccountsService } from '../../accounts/accounts.service';
import { CarrierAccount } from '../../accounts/entities/carrier-account.entity';
import { FedexCredentials } from '../../../common/types/carrier-credentials.types';

const FEDEX_BASE = 'https://apis-sandbox.fedex.com';

function makeAccount(): CarrierAccount {
  return {
    id: 'acct-fedex-1',
    carrier: 'fedex',
    displayName: 'FedEx Sandbox',
    accountNo: '740561073',
    providerType: 'direct',
    isActive: true,
    apiKeyEncrypted: 'irrelevant',
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  } as CarrierAccount;
}

function makeAccountsService(creds: FedexCredentials | null) {
  return {
    decryptCredentials: jest.fn().mockReturnValue(creds),
    decryptApiKey: jest.fn(),
  } as unknown as AccountsService;
}

function buildRateRequest() {
  return {
    account: makeAccount(),
    parcel: { weightLb: 5, lengthIn: 10, widthIn: 8, heightIn: 6 },
    fromAddress: {
      street1: '123 Main St',
      city: 'Memphis',
      state: 'TN',
      postalCode: '38116',
      country: 'US',
    },
    toAddress: {
      street1: '500 Oak Ave',
      city: 'Dallas',
      state: 'TX',
      postalCode: '75201',
      country: 'US',
    },
  } as Parameters<FedexAdapter['rate']>[0];
}

describe('FedexAdapter', () => {
  let adapter: FedexAdapter;
  let cache: OAuth2TokenCache;
  let mapper: CarrierErrorMapper;
  let accounts: AccountsService;

  const creds: FedexCredentials = {
    clientId: 'CID',
    clientSecret: 'SECRET',
    accountNumber: '740561073',
  };

  beforeAll(() => {
    nock.disableNetConnect();
  });

  beforeEach(() => {
    process.env.FEDEX_API_BASE = FEDEX_BASE;
    cache = new OAuth2TokenCache();
    mapper = new CarrierErrorMapper();
    accounts = makeAccountsService(creds);
    adapter = new FedexAdapter(accounts, cache, mapper);
    nock.cleanAll();
  });

  afterAll(() => {
    nock.enableNetConnect();
    nock.restore();
  });

  it('gets a token, calls /rate/v1/rates/quotes and returns rates', async () => {
    nock(FEDEX_BASE)
      .post('/oauth/token')
      .reply(200, { access_token: 'TKN', token_type: 'bearer', expires_in: 3600 });

    nock(FEDEX_BASE)
      .post('/rate/v1/rates/quotes')
      .reply(200, {
        output: {
          rateReplyDetails: [
            {
              serviceType: 'FEDEX_GROUND',
              ratedShipmentDetails: [
                {
                  shipmentRateDetail: {
                    totalNetCharge: { amount: 12.34, currency: 'USD' },
                  },
                },
              ],
              operationalDetail: { transitTime: 'FOUR_DAYS' },
            },
            {
              serviceType: 'FEDEX_2_DAY',
              ratedShipmentDetails: [
                {
                  shipmentRateDetail: {
                    totalNetCharge: { amount: 25.5, currency: 'USD' },
                  },
                },
              ],
              operationalDetail: { commitDays: 2 },
            },
          ],
        },
      });

    const results = await adapter.rate(buildRateRequest());
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      carrier: 'fedex',
      carrierAccountId: 'acct-fedex-1',
      serviceCode: 'FEDEX_GROUND',
      rateAmount: '12.34',
      currency: 'USD',
      deliveryDays: 4,
    });
    expect(results[1].deliveryDays).toBe(2);
  });

  it('reuses cached token on second call', async () => {
    nock(FEDEX_BASE)
      .post('/oauth/token')
      .reply(200, { access_token: 'TKN2', token_type: 'bearer', expires_in: 3600 });

    nock(FEDEX_BASE)
      .post('/rate/v1/rates/quotes')
      .twice()
      .reply(200, {
        output: {
          rateReplyDetails: [
            {
              serviceType: 'FEDEX_GROUND',
              ratedShipmentDetails: [
                { shipmentRateDetail: { totalNetCharge: { amount: 9.99, currency: 'USD' } } },
              ],
            },
          ],
        },
      });

    const r1 = await adapter.rate(buildRateRequest());
    const r2 = await adapter.rate(buildRateRequest());
    expect(r1).toHaveLength(1);
    expect(r2).toHaveLength(1);
    expect(nock.pendingMocks()).toEqual([]);
  });

  it('throws ServiceUnavailableException when credentials missing/invalid', async () => {
    accounts = makeAccountsService(null);
    adapter = new FedexAdapter(accounts, cache, mapper);
    await expect(adapter.rate(buildRateRequest())).rejects.toThrow(/凭据缺失|格式错误/);
  });

  it('propagates auth error from token endpoint', async () => {
    nock(FEDEX_BASE).post('/oauth/token').reply(401, { errors: [{ code: 'AUTH.ERROR', message: 'bad key' }] });

    await expect(adapter.rate(buildRateRequest())).rejects.toMatchObject({
      response: { status: 401 },
    });
  });

  it('skips services with no rateReplyDetails entries', async () => {
    nock(FEDEX_BASE)
      .post('/oauth/token')
      .reply(200, { access_token: 'TKN', token_type: 'bearer', expires_in: 3600 });
    nock(FEDEX_BASE)
      .post('/rate/v1/rates/quotes')
      .reply(200, { output: { rateReplyDetails: [] } });

    const results = await adapter.rate(buildRateRequest());
    expect(results).toEqual([]);
  });

  it('registers a fedex error extractor that maps INVALID.INPUT.EXCEPTION', async () => {
    const err = {
      isAxiosError: true,
      response: {
        status: 400,
        data: { errors: [{ code: 'INVALID.INPUT.EXCEPTION', message: 'bad address' }] },
      },
    };
    const mapped = mapper.map('fedex', err);
    // 400 → INVALID_REQUEST via generic mapper (first match wins)
    expect(mapped.errorCode).toBe(CarrierErrorCode.INVALID_REQUEST);
  });

  it('fedex extractor maps AUTH.* codes when response is not an axios error', () => {
    const err = {
      response: { data: { errors: [{ code: 'AUTH.FAILED', message: 'bad key' }] } },
    };
    const mapped = mapper.map('fedex', err);
    expect(mapped.errorCode).toBe(CarrierErrorCode.AUTH);
  });

  it('fedex extractor maps VALIDATION codes to INVALID_REQUEST', () => {
    const err = {
      response: { data: { errors: [{ code: 'VALIDATION.ERROR', message: 'bad payload' }] } },
    };
    const mapped = mapper.map('fedex', err);
    expect(mapped.errorCode).toBe(CarrierErrorCode.INVALID_REQUEST);
  });

  it('fedex extractor maps SYSTEM.UNAVAILABLE codes', () => {
    const err = {
      response: { data: { errors: [{ code: 'SYSTEM.UNAVAILABLE.ERROR', message: 'down' }] } },
    };
    const mapped = mapper.map('fedex', err);
    expect(mapped.errorCode).toBe(CarrierErrorCode.SERVICE_UNAVAILABLE);
  });

  it('extracts transit days from FedEx commitDays and transitTime', () => {
    const extract = (
      adapter as unknown as {
        extractTransitDays: (detail: unknown) => number | undefined;
      }
    ).extractTransitDays.bind(adapter);
    expect(extract({ operationalDetail: { commitDays: 3 } })).toBe(3);
    expect(extract({ operationalDetail: { transitTime: 'TWO_DAYS' } })).toBe(2);
    expect(extract({ operationalDetail: { transitTime: 'UNKNOWN' } })).toBeUndefined();
    expect(extract({})).toBeUndefined();
  });

  it('extracts amount from totalNetCharge in various shapes', () => {
    const extract = (
      adapter as unknown as {
        extractAmount: (detail: unknown) => { amount: string; currency: string } | null;
      }
    ).extractAmount.bind(adapter);
    expect(
      extract({
        ratedShipmentDetails: [{ totalNetCharge: 12.5, currency: 'USD' }],
      }),
    ).toEqual({ amount: '12.5', currency: 'USD' });
    expect(
      extract({
        ratedShipmentDetails: [{ totalNetCharge: { amount: 7.77, currency: 'CAD' } }],
      }),
    ).toEqual({ amount: '7.77', currency: 'CAD' });
    expect(extract({ ratedShipmentDetails: [] })).toBeNull();
  });

  it('createShipment returns trackingNo + label Buffer when FedEx returns encodedLabel', async () => {
    nock(FEDEX_BASE)
      .post('/oauth/token')
      .reply(200, { access_token: 'TKN', token_type: 'bearer', expires_in: 3600 });
    nock(FEDEX_BASE)
      .post('/ship/v1/shipments')
      .reply(200, {
        output: {
          transactionShipments: [
            {
              masterTrackingNumber: '794611112233',
              pieceResponses: [
                {
                  trackingNumber: '794611112233',
                  packageDocuments: [
                    {
                      contentType: 'LABEL',
                      encodedLabel: Buffer.from('FAKE-ZPL-BYTES').toString('base64'),
                    },
                  ],
                },
              ],
            },
          ],
        },
      });

    const req = {
      ...buildRateRequest(),
      serviceCode: 'FEDEX_GROUND',
      labelFormat: 'ZPL',
    } as unknown as Parameters<FedexAdapter['createShipment']>[0];

    const result = await adapter.createShipment(req);
    expect(result.trackingNo).toBe('794611112233');
    expect(result.labelFormat).toBe('ZPL');
    expect(Buffer.isBuffer(result.labelData)).toBe(true);
    expect(result.labelData?.toString()).toBe('FAKE-ZPL-BYTES');
  });

  it('createShipment throws when both encodedLabel and url are missing', async () => {
    nock(FEDEX_BASE)
      .post('/oauth/token')
      .reply(200, { access_token: 'TKN', token_type: 'bearer', expires_in: 3600 });
    nock(FEDEX_BASE)
      .post('/ship/v1/shipments')
      .reply(200, {
        output: {
          transactionShipments: [{ pieceResponses: [{ packageDocuments: [{}] }] }],
        },
      });
    const req = {
      ...buildRateRequest(),
      serviceCode: 'FEDEX_GROUND',
    } as unknown as Parameters<FedexAdapter['createShipment']>[0];
    await expect(adapter.createShipment(req)).rejects.toThrow(/encodedLabel/);
  });

  it('track returns scanEvents mapped to TrackingEventDto[]', async () => {
    nock(FEDEX_BASE)
      .post('/oauth/token')
      .reply(200, { access_token: 'TKN', token_type: 'bearer', expires_in: 3600 });
    nock(FEDEX_BASE)
      .post('/track/v1/trackingnumbers')
      .reply(200, {
        output: {
          completeTrackResults: [
            {
              trackingNumber: 'TRK1',
              trackResults: [
                {
                  scanEvents: [
                    {
                      date: '2026-04-23T12:34:56-05:00',
                      eventType: 'PU',
                      eventDescription: 'Picked up',
                      scanLocation: { city: 'Memphis', stateOrProvinceCode: 'TN', countryCode: 'US' },
                    },
                    {
                      date: '2026-04-24T08:00:00-05:00',
                      eventType: 'IT',
                      eventDescription: 'In transit',
                      scanLocation: { city: 'Dallas', stateOrProvinceCode: 'TX', countryCode: 'US' },
                    },
                  ],
                },
              ],
            },
          ],
        },
      });

    const events = await adapter.track({ account: makeAccount(), trackingNo: 'TRK1' });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      eventCode: 'PU',
      description: 'Picked up',
      location: 'Memphis, TN, US',
    });
    expect(events[0].eventAt).toBeInstanceOf(Date);
  });

  it('track falls back to latestStatusDetail when no scanEvents present', async () => {
    nock(FEDEX_BASE)
      .post('/oauth/token')
      .reply(200, { access_token: 'TKN', token_type: 'bearer', expires_in: 3600 });
    nock(FEDEX_BASE)
      .post('/track/v1/trackingnumbers')
      .reply(200, {
        output: {
          completeTrackResults: [
            {
              trackResults: [
                {
                  latestStatusDetail: {
                    code: 'DL',
                    description: 'Delivered',
                    scanLocation: { city: 'Dallas', stateOrProvinceCode: 'TX', countryCode: 'US' },
                  },
                },
              ],
            },
          ],
        },
      });

    const events = await adapter.track({ account: makeAccount(), trackingNo: 'TRK1' });
    expect(events).toHaveLength(1);
    expect(events[0].eventCode).toBe('DL');
  });

  it('voidShipment still throws NotImplemented (Week 5+)', async () => {
    await expect(
      adapter.voidShipment({ account: makeAccount(), trackingNo: 'TRK1' }),
    ).rejects.toThrow(/Week 3|not implemented/i);
  });
});
