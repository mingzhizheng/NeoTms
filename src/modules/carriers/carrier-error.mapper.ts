import { Injectable } from '@nestjs/common';
import { AxiosError } from 'axios';
import { CarrierCode } from '../accounts/entities/carrier-account.entity';
import { CarrierErrorCode, CarrierErrorInfo } from '../../common/types/carrier-error.types';

export type CarrierErrorExtractor = (error: unknown) => CarrierErrorInfo | null;

/**
 * Maps raw adapter errors (axios, thrown objects, carrier-specific payloads)
 * into the unified {@link CarrierErrorCode} enum.
 *
 * Generic HTTP mapping is applied first; if no match, registered per-carrier
 * extractors are consulted in registration order.
 */
@Injectable()
export class CarrierErrorMapper {
  private readonly registry = new Map<CarrierCode, CarrierErrorExtractor[]>();

  register(carrier: CarrierCode, extractor: CarrierErrorExtractor): void {
    const list = this.registry.get(carrier) ?? [];
    list.push(extractor);
    this.registry.set(carrier, list);
  }

  map(carrier: CarrierCode, error: unknown): CarrierErrorInfo {
    const generic = this.mapGeneric(error);
    if (generic) return generic;

    for (const extractor of this.registry.get(carrier) ?? []) {
      const result = extractor(error);
      if (result) return result;
    }

    const message = error instanceof Error ? error.message : String(error);
    return { errorCode: CarrierErrorCode.UNKNOWN, errorMessage: message };
  }

  private mapGeneric(error: unknown): CarrierErrorInfo | null {
    if (!error) return null;

    const maybeAxios = error as AxiosError & { code?: string };

    if (maybeAxios.code === 'ECONNABORTED' || maybeAxios.code === 'ETIMEDOUT') {
      return {
        errorCode: CarrierErrorCode.TIMEOUT,
        errorMessage: 'Upstream request timed out',
      };
    }

    if (maybeAxios.isAxiosError && maybeAxios.response) {
      const status = maybeAxios.response.status;
      if (status === 401 || status === 403) {
        return {
          errorCode: CarrierErrorCode.AUTH,
          errorMessage: `Upstream auth failed (HTTP ${status})`,
          httpStatus: status,
        };
      }
      if (status === 429) {
        return {
          errorCode: CarrierErrorCode.RATE_LIMIT,
          errorMessage: 'Upstream rate limit hit (HTTP 429)',
          httpStatus: status,
        };
      }
      if (status >= 500) {
        return {
          errorCode: CarrierErrorCode.SERVICE_UNAVAILABLE,
          errorMessage: `Upstream unavailable (HTTP ${status})`,
          httpStatus: status,
        };
      }
      if (status >= 400) {
        return {
          errorCode: CarrierErrorCode.INVALID_REQUEST,
          errorMessage: `Upstream rejected request (HTTP ${status})`,
          httpStatus: status,
        };
      }
    }

    return null;
  }
}
