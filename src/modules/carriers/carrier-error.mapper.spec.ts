import { AxiosError } from 'axios';
import { CarrierErrorMapper } from './carrier-error.mapper';
import { CarrierErrorCode } from '../../common/types/carrier-error.types';

function axiosError(status: number, data: unknown = {}): AxiosError {
  const err = new Error(`HTTP ${status}`) as AxiosError;
  (err as unknown as { isAxiosError: boolean }).isAxiosError = true;
  (err as unknown as { response: unknown }).response = { status, data } as unknown;
  return err;
}

describe('CarrierErrorMapper', () => {
  let mapper: CarrierErrorMapper;

  beforeEach(() => {
    mapper = new CarrierErrorMapper();
  });

  it('maps HTTP 401 to AUTH', () => {
    const { errorCode } = mapper.map('fedex', axiosError(401));
    expect(errorCode).toBe(CarrierErrorCode.AUTH);
  });

  it('maps HTTP 429 to RATE_LIMIT', () => {
    const { errorCode } = mapper.map('ups', axiosError(429));
    expect(errorCode).toBe(CarrierErrorCode.RATE_LIMIT);
  });

  it('maps HTTP 503 to SERVICE_UNAVAILABLE', () => {
    const { errorCode } = mapper.map('ups', axiosError(503));
    expect(errorCode).toBe(CarrierErrorCode.SERVICE_UNAVAILABLE);
  });

  it('maps HTTP 404 to SERVICE_UNAVAILABLE (not INVALID_REQUEST)', () => {
    const { errorCode, errorMessage } = mapper.map('ups', axiosError(404));
    expect(errorCode).toBe(CarrierErrorCode.SERVICE_UNAVAILABLE);
    expect(errorMessage).toMatch(/404/);
  });

  it('maps NestJS HttpException with credential keyword to AUTH', async () => {
    const { ServiceUnavailableException } = await import('@nestjs/common');
    const err = new ServiceUnavailableException('承运商账号 xxx 凭据解析失败（非合法 JSON）');
    const { errorCode } = mapper.map('fedex', err);
    expect(errorCode).toBe(CarrierErrorCode.AUTH);
  });

  it('maps HTTP 400 to INVALID_REQUEST', () => {
    const { errorCode } = mapper.map('fedex', axiosError(400));
    expect(errorCode).toBe(CarrierErrorCode.INVALID_REQUEST);
  });

  it('maps ECONNABORTED to TIMEOUT', () => {
    const err = new Error('timeout') as AxiosError & { code?: string };
    err.code = 'ECONNABORTED';
    const { errorCode } = mapper.map('ups', err);
    expect(errorCode).toBe(CarrierErrorCode.TIMEOUT);
  });

  it('falls back to UNKNOWN for non-HTTP errors', () => {
    const { errorCode, errorMessage } = mapper.map('usps', new Error('random failure'));
    expect(errorCode).toBe(CarrierErrorCode.UNKNOWN);
    expect(errorMessage).toContain('random failure');
  });

  it('uses per-carrier extractor when registered', () => {
    mapper.register('fedex', (err) => {
      const code = (err as { response?: { data?: { errors?: Array<{ code?: string }> } } })
        ?.response?.data?.errors?.[0]?.code;
      if (code === 'CUSTOM.FEDEX.ERROR') {
        return { errorCode: CarrierErrorCode.INVALID_REQUEST, errorMessage: 'Custom FedEx' };
      }
      return null;
    });
    const err = new Error('x') as AxiosError;
    (err as unknown as { response: unknown }).response = {
      status: 200, // not caught by generic mapping → falls to extractor
      data: { errors: [{ code: 'CUSTOM.FEDEX.ERROR', message: 'n/a' }] },
    };
    const { errorCode, errorMessage } = mapper.map('fedex', err);
    expect(errorCode).toBe(CarrierErrorCode.INVALID_REQUEST);
    expect(errorMessage).toBe('Custom FedEx');
  });
});
