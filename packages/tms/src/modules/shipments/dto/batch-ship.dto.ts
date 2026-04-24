import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { CreateShipmentBodyDto } from './create-shipment.dto';

export const BATCH_MAX_ITEMS = 50;
export const BATCH_DEFAULT_CONCURRENCY = 5;
export const BATCH_MAX_CONCURRENCY = 10;

export class BatchShipBodyDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BATCH_MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => CreateShipmentBodyDto)
  shipments!: CreateShipmentBodyDto[];

  /**
   * Optional per-batch parallelism cap. Defaults to 5 to stay under typical
   * carrier rate limits (UPS allows ~10/s, FedEx ~5/s for ground rates).
   */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(BATCH_MAX_CONCURRENCY)
  concurrency?: number;
}

export interface BatchShipResultItem {
  index: number;
  externalOrderId?: string;
  success: boolean;
  shipmentId?: string;
  trackingNo?: string | null;
  carrier?: string;
  serviceCode?: string;
  rateAmount?: string;
  currency?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface BatchShipResponse {
  total: number;
  successes: number;
  failures: number;
  results: BatchShipResultItem[];
}
