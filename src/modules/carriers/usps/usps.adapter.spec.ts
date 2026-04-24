import nock = require('nock');
import { UspsAdapter } from './usps.adapter';
import { OAuth2TokenCache } from '../oauth2-token-cache.service';
import { CarrierErrorMapper } from '../carrier-error.mapper';
import { AccountsService } from '../../accounts/accounts.service';
import { CarrierAccount } from '../../accounts/entities/carrier-account.entity';
import { UspsCredentials } from '../../../common/types/carrier-credentials.types';
import { USPS_DEFAULT_MAIL_CLASSES } from './usps.constants';

const USPS_BASE = 'https://apis-tem.usps.com';

function makeAccount(overrides: Partial<CarrierAccount> = {}): CarrierAccount {
  return {
    id: 'acct-usps-1',
    carrier: 'usps',
    displayName: 'USPS TEM',
    accountNo: '900000000',
    providerType: 'direct',
    isActive: true,
    apiKeyEncrypted: 'x',
    metadata: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as CarrierAccount;
}

function buildRateRequest(opts: { account?: CarrierAccount; serviceCode?: string } = {}) {
  return {
    account: opts.account ?? makeAccount(),
    serviceCode: opts.serviceCode,
    parcel: { weightLb: 7, lengthIn: 9, widthIn: 6, heightIn: 4 },
    fromAddress: {
      postalCode: '78664',
      country: 'US',
    },
    toAddress: {
      postalCode: '78665',
      country: 'US',
    },
  } as Parameters<UspsAdapter['rate']>[0];
}

function stubTokenOnce(token = 'USPS-TKN') {
  return nock(USPS_BASE)
    .post('/oauth2/v3/token', (body) => {
      return (
        typeof body === 'object' &&
        body.grant_type === 'client_credentials' &&
        typeof body.client_id === 'string' &&
        typeof body.client_secret === 'string'
      );
    })
    .reply(200, { access_token: token, token_type: 'Bearer', expires_in: 28799 });
}

function stubRateSuccess(mailClass: string, price: number) {
  return nock(USPS_BASE)
    .post('/prices/v3/base-rates/search', (body) => body.mailClass === mailClass)
    .reply(200, {
      totalBasePrice: price,
      rates: [
        {
          SKU: `SKU-${mailClass}`,
          description: `${mailClass} rate`,
          priceType: 'COMMERCIAL',
          price,
          weight: 7,
          dimWeight: 0,
          mailClass,
          zone: '03',
        },
      ],
    });
}

describe('UspsAdapter', () => {
  let adapter: UspsAdapter;
  let cache: OAuth2TokenCache;
  let mapper: CarrierErrorMapper;
  let accounts: AccountsService;

  const creds: UspsCredentials = {
    clientId: 'USPS_CID',
    clientSecret: 'USPS_SEC',
    accountNumber: '900000000',
  };

  beforeAll(() => {
    nock.disableNetConnect();
  });

  beforeEach(() => {
    process.env.USPS_API_BASE = USPS_BASE;
    cache = new OAuth2TokenCache();
    mapper = new CarrierErrorMapper();
    accounts = {
      decryptCredentials: jest.fn().mockReturnValue(creds),
      decryptApiKey: jest.fn(),
    } as unknown as AccountsService;
    adapter = new UspsAdapter(accounts, cache, mapper);
    nock.cleanAll();
  });

  afterAll(() => {
    nock.enableNetConnect();
    nock.restore();
  });

  it('token body is JSON (not form-encoded) with grant_type=client_credentials', async () => {
    stubTokenOnce();
    for (const mc of USPS_DEFAULT_MAIL_CLASSES) {
      stubRateSuccess(mc, 10 + mc.length);
    }
    await adapter.rate(buildRateRequest());
    expect(nock.pendingMocks()).toEqual([]);
  });

  it('fires 3 default mailClass requests in parallel and aggregates rates', async () => {
    stubTokenOnce();
    stubRateSuccess('GROUND_ADVANTAGE', 8.02);
    stubRateSuccess('PRIORITY_MAIL', 12.5);
    stubRateSuccess('PRIORITY_MAIL_EXPRESS', 25.3);

    const results = await adapter.rate(buildRateRequest());
    expect(results).toHaveLength(3);
    const codes = results.map((r) => r.serviceCode).sort();
    expect(codes).toEqual(['GROUND_ADVANTAGE', 'PRIORITY_MAIL', 'PRIORITY_MAIL_EXPRESS']);
    expect(results[0].rateAmount).toMatch(/^\d+\.\d{2}$/);
    expect(results[0].carrierAccountId).toBe('acct-usps-1');
  });

  it('when serviceCode matches a known mailClass, only calls /base-rates once', async () => {
    stubTokenOnce();
    stubRateSuccess('PRIORITY_MAIL', 12.5);
    const results = await adapter.rate(
      buildRateRequest({ serviceCode: 'PRIORITY_MAIL' }),
    );
    expect(results).toHaveLength(1);
    expect(results[0].serviceCode).toBe('PRIORITY_MAIL');
    expect(nock.pendingMocks()).toEqual([]);
  });

  it('returns partial rates when one mailClass fails', async () => {
    stubTokenOnce();
    stubRateSuccess('GROUND_ADVANTAGE', 8.02);
    nock(USPS_BASE)
      .post('/prices/v3/base-rates/search', (b) => b.mailClass === 'PRIORITY_MAIL')
      .reply(400, { errors: [{ code: 'INVALID_REQUEST', message: 'bad zip' }] });
    stubRateSuccess('PRIORITY_MAIL_EXPRESS', 25.3);

    const results = await adapter.rate(buildRateRequest());
    expect(results).toHaveLength(2);
    const codes = results.map((r) => r.serviceCode).sort();
    expect(codes).toEqual(['GROUND_ADVANTAGE', 'PRIORITY_MAIL_EXPRESS']);
  });

  it('throws when every mailClass fails (for ratesMulti to surface as carrier error)', async () => {
    stubTokenOnce();
    for (const mc of USPS_DEFAULT_MAIL_CLASSES) {
      nock(USPS_BASE)
        .post('/prices/v3/base-rates/search', (b) => b.mailClass === mc)
        .reply(503, { message: 'temporarily unavailable' });
    }
    await expect(adapter.rate(buildRateRequest())).rejects.toMatchObject({
      response: { status: 503 },
    });
  });

  it('falls back to RETAIL when credentials have no accountNumber', async () => {
    accounts = {
      decryptCredentials: jest
        .fn()
        .mockReturnValue({ clientId: 'x', clientSecret: 'y' } as UspsCredentials),
      decryptApiKey: jest.fn(),
    } as unknown as AccountsService;
    adapter = new UspsAdapter(accounts, cache, mapper);

    stubTokenOnce();
    let sentBody: { priceType?: string; accountType?: string; accountNumber?: string } | undefined;
    nock(USPS_BASE)
      .post('/prices/v3/base-rates/search', (b) => {
        sentBody = b;
        return b.mailClass === 'GROUND_ADVANTAGE';
      })
      .reply(200, {
        rates: [{ mailClass: 'GROUND_ADVANTAGE', price: 7.5 }],
      });
    // Other 2 can fail silently — we just need to verify the one successful request body
    for (const mc of ['PRIORITY_MAIL', 'PRIORITY_MAIL_EXPRESS']) {
      nock(USPS_BASE)
        .post('/prices/v3/base-rates/search', (b) => b.mailClass === mc)
        .reply(400, { message: 'missing account' });
    }

    const results = await adapter.rate(buildRateRequest());
    expect(results).toHaveLength(1);
    expect(sentBody?.priceType).toBe('RETAIL');
    expect(sentBody?.accountType).toBeUndefined();
    expect(sentBody?.accountNumber).toBeUndefined();
  });

  it('honors account.metadata.usps overrides', async () => {
    const account = makeAccount({
      metadata: {
        usps: {
          priceType: 'RETAIL',
          rateIndicator: 'SP',
          processingCategory: 'NONMACHINABLE',
        },
      } as unknown as Record<string, unknown>,
    });

    stubTokenOnce();
    let sentBody: { rateIndicator?: string; processingCategory?: string; priceType?: string } | undefined;
    nock(USPS_BASE)
      .post('/prices/v3/base-rates/search', (b) => {
        sentBody = b;
        return b.mailClass === 'GROUND_ADVANTAGE';
      })
      .reply(200, { rates: [{ mailClass: 'GROUND_ADVANTAGE', price: 9.99 }] });
    for (const mc of ['PRIORITY_MAIL', 'PRIORITY_MAIL_EXPRESS']) {
      nock(USPS_BASE)
        .post('/prices/v3/base-rates/search', (b) => b.mailClass === mc)
        .reply(200, { rates: [{ mailClass: mc, price: 12 }] });
    }

    const results = await adapter.rate(buildRateRequest({ account }));
    expect(results).toHaveLength(3);
    expect(sentBody?.rateIndicator).toBe('SP');
    expect(sentBody?.processingCategory).toBe('NONMACHINABLE');
    expect(sentBody?.priceType).toBe('RETAIL');
  });

  it('throws ServiceUnavailableException on missing/malformed credentials', async () => {
    accounts = {
      decryptCredentials: jest.fn().mockReturnValue(null),
      decryptApiKey: jest.fn(),
    } as unknown as AccountsService;
    adapter = new UspsAdapter(accounts, cache, mapper);
    await expect(adapter.rate(buildRateRequest())).rejects.toThrow(/凭据缺失|格式错误/);
  });

  it('usps errorMapper maps auth-like bodies to AUTH', () => {
    const err = {
      response: {
        data: { errors: [{ code: 'invalid_client', message: 'bad secret' }] },
      },
    };
    const mapped = mapper.map('usps', err);
    expect(mapped.errorCode).toBe('AUTH');
  });

  it('usps errorMapper maps validation-like bodies to INVALID_REQUEST', () => {
    const err = {
      response: {
        data: { errors: [{ code: 'BAD_REQUEST', message: 'missing weight' }] },
      },
    };
    const mapped = mapper.map('usps', err);
    expect(mapped.errorCode).toBe('INVALID_REQUEST');
  });

  it('defaults mailingDate to today (YYYY-MM-DD) when metadata.usps.mailingDate is absent', async () => {
    stubTokenOnce();
    let sentBody: { mailingDate?: string } | undefined;
    nock(USPS_BASE)
      .post('/prices/v3/base-rates/search', (b) => {
        sentBody = b;
        return b.mailClass === 'GROUND_ADVANTAGE';
      })
      .reply(200, { rates: [{ mailClass: 'GROUND_ADVANTAGE', price: 8 }] });
    for (const mc of ['PRIORITY_MAIL', 'PRIORITY_MAIL_EXPRESS']) {
      nock(USPS_BASE)
        .post('/prices/v3/base-rates/search', (b) => b.mailClass === mc)
        .reply(200, { rates: [{ mailClass: mc, price: 12 }] });
    }
    await adapter.rate(buildRateRequest());
    expect(sentBody?.mailingDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const today = new Date().toISOString().slice(0, 10);
    expect(sentBody?.mailingDate).toBe(today);
  });

  it('serviceCode input is case-insensitive + supports hyphens (priority_mail → PRIORITY_MAIL)', async () => {
    stubTokenOnce();
    stubRateSuccess('PRIORITY_MAIL', 11.5);
    const results = await adapter.rate(
      buildRateRequest({ serviceCode: 'priority-mail' }),
    );
    expect(results).toHaveLength(1);
    expect(results[0].serviceCode).toBe('PRIORITY_MAIL');
    expect(nock.pendingMocks()).toEqual([]);
  });

  it('usps extractor maps service_unavailable to SERVICE_UNAVAILABLE', () => {
    const err = {
      response: {
        data: { errors: [{ code: 'SERVICE_UNAVAILABLE', message: 'planned maintenance' }] },
      },
    };
    const mapped = mapper.map('usps', err);
    expect(mapped.errorCode).toBe('SERVICE_UNAVAILABLE');
  });

  it('usps extractor falls back to UNKNOWN for unrecognized codes', () => {
    const err = {
      response: {
        data: { errors: [{ code: 'RATE_API_QUIRK_12345', message: 'strange' }] },
      },
    };
    const mapped = mapper.map('usps', err);
    expect(mapped.errorCode).toBe('UNKNOWN');
  });

  it('pickPrimaryFailure escalates AUTH over 5xx over 4xx when every mailClass fails', async () => {
    stubTokenOnce();
    nock(USPS_BASE)
      .post('/prices/v3/base-rates/search', (b) => b.mailClass === 'GROUND_ADVANTAGE')
      .reply(400, { errors: [{ message: 'bad zip' }] });
    nock(USPS_BASE)
      .post('/prices/v3/base-rates/search', (b) => b.mailClass === 'PRIORITY_MAIL')
      .reply(503, { message: 'unavailable' });
    nock(USPS_BASE)
      .post('/prices/v3/base-rates/search', (b) => b.mailClass === 'PRIORITY_MAIL_EXPRESS')
      .reply(401, { errors: [{ code: 'unauthorized', message: 'bad token' }] });

    await expect(adapter.rate(buildRateRequest())).rejects.toMatchObject({
      response: { status: 401 },
    });
  });

  it('createShipment requires paymentAuthToken in credentials', async () => {
    // Default `creds` from outer beforeEach has no paymentAuthToken
    const req = {
      ...buildRateRequest(),
      serviceCode: 'PRIORITY_MAIL',
    } as unknown as Parameters<UspsAdapter['createShipment']>[0];
    await expect(adapter.createShipment(req)).rejects.toThrow(/paymentAuthToken/);
  });

  it('createShipment parses multipart label response (labelImage + labelMetadata)', async () => {
    const credsWithPayment = {
      clientId: 'USPS_CID',
      clientSecret: 'USPS_SEC',
      accountNumber: '900000000',
      paymentAuthToken: 'PAY-TKN',
    };
    accounts = {
      decryptCredentials: jest.fn().mockReturnValue(credsWithPayment),
      decryptApiKey: jest.fn(),
    } as unknown as AccountsService;
    adapter = new UspsAdapter(accounts, cache, mapper);

    stubTokenOnce();

    const boundary = '----nockBoundary';
    const labelBytes = Buffer.from('FAKE-USPS-ZPL-BYTES', 'utf8');
    const metadata = JSON.stringify({ trackingNumber: '9405511899560000000001', postageCost: 8.5 });
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\n`),
      Buffer.from('Content-Disposition: form-data; name="labelImage"; filename="labelImage.zpl"\r\n'),
      Buffer.from('Content-Type: application/octet-stream\r\n\r\n'),
      labelBytes,
      Buffer.from(`\r\n--${boundary}\r\n`),
      Buffer.from('Content-Disposition: form-data; name="labelMetadata"\r\n'),
      Buffer.from('Content-Type: application/json\r\n\r\n'),
      Buffer.from(metadata),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);

    nock(USPS_BASE)
      .post('/labels/v3/label')
      .reply(200, body, { 'content-type': `multipart/form-data; boundary=${boundary}` });

    const req = {
      ...buildRateRequest(),
      serviceCode: 'PRIORITY_MAIL',
      labelFormat: 'ZPL',
    } as unknown as Parameters<UspsAdapter['createShipment']>[0];
    const result = await adapter.createShipment(req);
    expect(result.trackingNo).toBe('9405511899560000000001');
    expect(Buffer.isBuffer(result.labelData)).toBe(true);
    expect(result.labelData?.toString()).toBe('FAKE-USPS-ZPL-BYTES');
    expect(result.rateAmount).toBe('8.5');
  });

  it('createShipment normalizes serviceCode case/separator like rate() (priority-mail → PRIORITY_MAIL)', async () => {
    const credsWithPayment = {
      clientId: 'USPS_CID',
      clientSecret: 'USPS_SEC',
      accountNumber: '900000000',
      paymentAuthToken: 'PAY-TKN',
    };
    accounts = {
      decryptCredentials: jest.fn().mockReturnValue(credsWithPayment),
      decryptApiKey: jest.fn(),
    } as unknown as AccountsService;
    adapter = new UspsAdapter(accounts, cache, mapper);

    stubTokenOnce();
    const boundary = 'B';
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\n`),
      Buffer.from('Content-Disposition: form-data; name="labelImage"\r\n\r\n'),
      Buffer.from('L'),
      Buffer.from(`\r\n--${boundary}\r\n`),
      Buffer.from('Content-Disposition: form-data; name="labelMetadata"\r\n\r\n'),
      Buffer.from('{"trackingNumber":"T"}'),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    let sentBody: { packageDescription?: { mailClass?: string } } | undefined;
    nock(USPS_BASE)
      .post('/labels/v3/label', (b) => {
        sentBody = b;
        return true;
      })
      .reply(200, body, { 'content-type': `multipart/form-data; boundary=${boundary}` });

    const req = {
      ...buildRateRequest(),
      serviceCode: 'priority-mail',
    } as unknown as Parameters<UspsAdapter['createShipment']>[0];
    await adapter.createShipment(req);
    expect(sentBody?.packageDescription?.mailClass).toBe('PRIORITY_MAIL');
  });

  it('createShipment wraps multipart parse failure into ServiceUnavailableException', async () => {
    const credsWithPayment = {
      clientId: 'USPS_CID',
      clientSecret: 'USPS_SEC',
      accountNumber: '900000000',
      paymentAuthToken: 'PAY-TKN',
    };
    accounts = {
      decryptCredentials: jest.fn().mockReturnValue(credsWithPayment),
      decryptApiKey: jest.fn(),
    } as unknown as AccountsService;
    adapter = new UspsAdapter(accounts, cache, mapper);

    stubTokenOnce();
    nock(USPS_BASE)
      .post('/labels/v3/label')
      .reply(200, Buffer.from('not-multipart-at-all'), {
        'content-type': 'multipart/form-data', // missing boundary
      });

    const req = {
      ...buildRateRequest(),
      serviceCode: 'PRIORITY_MAIL',
    } as unknown as Parameters<UspsAdapter['createShipment']>[0];
    await expect(adapter.createShipment(req)).rejects.toThrow(/标签响应解析失败|no boundary/i);
  });

  it('track maps trackingEvents[] from USPS v3 response', async () => {
    stubTokenOnce();
    nock(USPS_BASE)
      .get('/tracking/v3/tracking/9400111899560000000001')
      .reply(200, {
        trackingNumber: '9400111899560000000001',
        status: 'IN_TRANSIT',
        trackingEvents: [
          {
            eventType: 'ARRIVAL_AT_USPS_FACILITY',
            eventTimestamp: '2026-04-23T14:00:00Z',
            eventCity: 'Memphis',
            eventState: 'TN',
            eventCountry: 'US',
          },
          {
            eventType: 'OUT_FOR_DELIVERY',
            eventTimestamp: '2026-04-24T08:30:00Z',
            eventCity: 'Dallas',
            eventState: 'TX',
            eventCountry: 'US',
          },
        ],
      });

    const events = await adapter.track({ account: makeAccount(), trackingNo: '9400111899560000000001' });
    expect(events).toHaveLength(2);
    expect(events[0].eventCode).toBe('ARRIVAL_AT_USPS_FACILITY');
    expect(events[0].location).toBe('Memphis, TN, US');
    expect(events[1].eventAt.toISOString()).toBe('2026-04-24T08:30:00.000Z');
  });

  it('track surfaces snapshot status when no trackingEvents present', async () => {
    stubTokenOnce();
    nock(USPS_BASE)
      .get('/tracking/v3/tracking/EMPTY')
      .reply(200, {
        trackingNumber: 'EMPTY',
        status: 'PENDING',
        statusCategory: 'AWAITING_PICKUP',
      });
    const events = await adapter.track({ account: makeAccount(), trackingNo: 'EMPTY' });
    expect(events).toHaveLength(1);
    expect(events[0].eventCode).toBe('PENDING');
    expect(events[0].description).toBe('AWAITING_PICKUP');
  });

  it('voidShipment still throws NotImplemented (Week 5+)', async () => {
    await expect(
      adapter.voidShipment({ account: makeAccount(), trackingNo: 'T1' }),
    ).rejects.toThrow(/Week 4|not implemented/i);
  });
});
