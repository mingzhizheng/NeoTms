/**
 * USPS APIs v3 default parameters.
 * Override per-account via `carrier_accounts.metadata.usps`.
 */

export const USPS_DEFAULT_MAIL_CLASSES = [
  'GROUND_ADVANTAGE',
  'PRIORITY_MAIL',
  'PRIORITY_MAIL_EXPRESS',
] as const;

export type UspsMailClass = (typeof USPS_DEFAULT_MAIL_CLASSES)[number] | string;

export const USPS_KNOWN_MAIL_CLASSES = new Set<string>([
  'GROUND_ADVANTAGE',
  'PRIORITY_MAIL',
  'PRIORITY_MAIL_EXPRESS',
  'PARCEL_SELECT',
  'USPS_RETAIL_GROUND',
  'FIRST_CLASS_PACKAGE_SERVICE',
  'LIBRARY_MAIL',
  'MEDIA_MAIL',
  'BOUND_PRINTED_MATTER',
]);

export const USPS_DEFAULT_PRICE_TYPE = 'COMMERCIAL' as const; // when accountNumber present
export const USPS_FALLBACK_PRICE_TYPE = 'RETAIL' as const; // when accountNumber missing
export const USPS_DEFAULT_RATE_INDICATOR = 'DR' as const; // Dimensional Rectangular
export const USPS_DEFAULT_PROCESSING_CATEGORY = 'MACHINABLE' as const;
export const USPS_DEFAULT_DESTINATION_ENTRY_FACILITY_TYPE = 'NONE' as const;
export const USPS_DEFAULT_ACCOUNT_TYPE = 'EPS' as const;
