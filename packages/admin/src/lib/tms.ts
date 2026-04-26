'use client';

import axios, { AxiosError, AxiosInstance } from 'axios';
import { clearJwt, getJwt } from './auth';

/** TMS response envelope: { success, data, error: { code, message } | null }. */
interface Envelope<T> {
  success: boolean;
  data: T | null;
  error: { code: string; message: string } | null;
}

/**
 * Singleton axios instance pointed at the same origin as the admin UI; the
 * Next.js dev server proxies /api/* to the TMS (see next.config.mjs rewrites).
 *
 * Interceptors:
 *   - request:  attach Authorization: Bearer <jwt> if present
 *   - response: unwrap the envelope, throw on { success: false } so callers
 *               can use plain try/catch instead of checking success flags
 */
function makeClient(): AxiosInstance {
  const client = axios.create({ baseURL: '/api', timeout: 30_000 });

  client.interceptors.request.use((req) => {
    const jwt = getJwt();
    if (jwt) {
      req.headers.set('Authorization', `Bearer ${jwt}`);
    }
    return req;
  });

  client.interceptors.response.use(
    (res) => {
      // Unwrap envelope when present.
      const body = res.data as Envelope<unknown> | unknown;
      if (
        body &&
        typeof body === 'object' &&
        'success' in (body as object) &&
        'data' in (body as object) &&
        'error' in (body as object)
      ) {
        const env = body as Envelope<unknown>;
        if (!env.success) {
          throw new Error(env.error?.message ?? 'request failed');
        }
        res.data = env.data;
      }
      return res;
    },
    (err: AxiosError) => {
      if (err.response?.status === 401) {
        clearJwt();
        if (typeof window !== 'undefined') {
          // Bounce to login. Locale prefix is included by middleware.
          window.location.href = '/zh-CN/login';
        }
      }
      // Surface server-side error message when available.
      const data = err.response?.data as Envelope<unknown> | undefined;
      if (data?.error?.message) {
        throw new Error(data.error.message);
      }
      throw err;
    },
  );

  return client;
}

export const tms = makeClient();

// ─────────────────────── Domain types ───────────────────────

export type CarrierCode = 'fedex' | 'ups' | 'usps' | 'easypost';

export interface CarrierAccount {
  id: string;
  carrier: CarrierCode;
  displayName: string;
  providerType: 'direct' | 'easypost';
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  metadata?: Record<string, unknown> | null;
}

export interface ApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  isActive: boolean;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface CreatedApiKey extends ApiKey {
  /** Raw key, only returned at creation time. */
  key: string;
}

export interface Agent {
  id: string;
  warehouseId: string;
  name: string;
  keyPrefix: string;
  isActive: boolean;
  lastConnectedAt: string | null;
  lastDisconnectedAt: string | null;
  lastHeartbeatAt: string | null;
  connectionCount: number;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreatedAgent extends Agent {
  key: string;
}

export interface RatesRequest {
  carriers?: CarrierCode[];
  parcel: { weightLb: number; lengthIn: number; widthIn: number; heightIn: number };
  fromAddress: AddressBody;
  toAddress: AddressBody;
  strategy?: 'cheapest' | 'fastest' | 'weighted' | 'preferred_carrier';
  preferredCarrier?: CarrierCode;
  maxTransitDays?: number;
  excludeServices?: string[];
  noCache?: boolean;
}

export interface AddressBody {
  name: string;
  street1: string;
  street2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  phone?: string;
  email?: string;
}

export interface RatesResponse {
  rates: Array<{
    carrier: CarrierCode;
    carrierAccountId: string;
    serviceCode: string;
    rateAmount: string;
    currency: string;
    deliveryDays?: number;
    baseAmount?: string;
    surcharges?: Array<{ code: string; name: string; amount: string }>;
  }>;
  errors: Array<{ carrier: CarrierCode; carrierAccountId?: string; errorCode: string; errorMessage: string }>;
  strategy: string;
  cache: { hits: number; misses: number; total: number };
}
