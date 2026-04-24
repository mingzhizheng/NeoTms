import { ArrayNotEmpty, IsArray, IsIn, IsOptional, IsString, IsUrl, Length } from 'class-validator';
import type { WebhookEventType } from '../entities/webhook-subscription.entity';

export const WEBHOOK_EVENT_TYPES: WebhookEventType[] = [
  'tracking.updated',
  'shipment.created',
  'shipment.voided',
  'rate.requested',
];

export class CreateWebhookSubscriptionDto {
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] })
  url!: string;

  @IsArray()
  @ArrayNotEmpty()
  @IsIn(WEBHOOK_EVENT_TYPES, { each: true })
  eventTypes!: WebhookEventType[];

  @IsOptional()
  @IsString()
  @Length(16, 128)
  secret?: string;
}
