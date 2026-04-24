/**
 * JSON shape for FedEx/UPS credentials stored in carrier_accounts.credentials_encrypted.
 * EasyPost keeps its single-string api key via AccountsService.decryptApiKey().
 */

export interface FedexCredentials {
  clientId: string;
  clientSecret: string;
  accountNumber: string;
}

export interface UpsCredentials {
  clientId: string;
  clientSecret: string;
  accountNumber?: string;
}

export interface UspsCredentials {
  clientId: string;
  clientSecret: string;
  accountNumber?: string;
  /**
   * USPS labels v3 require a Payment Authorization Token (separate /payments/v3 API).
   * Phase 1 stores it as a long-lived value in credentials_encrypted; Phase 2 will
   * refresh it via the payments API like any other OAuth token.
   */
  paymentAuthToken?: string;
}

export type CarrierCredentials = FedexCredentials | UpsCredentials | UspsCredentials;

export function isFedexCredentials(value: unknown): value is FedexCredentials {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.clientId === 'string' &&
    typeof v.clientSecret === 'string' &&
    typeof v.accountNumber === 'string'
  );
}

export function isUpsCredentials(value: unknown): value is UpsCredentials {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.clientId === 'string' && typeof v.clientSecret === 'string';
}

export function isUspsCredentials(value: unknown): value is UspsCredentials {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return typeof v.clientId === 'string' && typeof v.clientSecret === 'string';
}
