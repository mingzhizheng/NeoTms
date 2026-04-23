export enum CarrierErrorCode {
  AUTH = 'AUTH',
  INVALID_REQUEST = 'INVALID_REQUEST',
  SERVICE_UNAVAILABLE = 'SERVICE_UNAVAILABLE',
  TIMEOUT = 'TIMEOUT',
  RATE_LIMIT = 'RATE_LIMIT',
  UNKNOWN = 'UNKNOWN',
}

export interface CarrierErrorInfo {
  errorCode: CarrierErrorCode;
  errorMessage: string;
  httpStatus?: number;
}
