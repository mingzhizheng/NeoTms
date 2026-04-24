import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import axios, { AxiosInstance } from 'axios';
import * as crypto from 'crypto';
import { In, LessThanOrEqual, Repository } from 'typeorm';
import {
  WebhookEventType,
  WebhookSubscription,
} from './entities/webhook-subscription.entity';
import { WebhookDelivery } from './entities/webhook-delivery.entity';

export interface PublicSubscription {
  id: string;
  url: string;
  eventTypes: WebhookEventType[];
  isActive: boolean;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  failureCount: number;
  createdAt: Date;
}

export interface CreateSubscriptionDto {
  url: string;
  eventTypes: WebhookEventType[];
  secret?: string;
}

const MAX_ATTEMPTS = 5;
const BACKOFF_SECONDS = [10, 60, 300, 900, 3600];

@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);
  private readonly http: AxiosInstance;

  constructor(
    @InjectRepository(WebhookSubscription)
    private readonly subRepo: Repository<WebhookSubscription>,
    @InjectRepository(WebhookDelivery)
    private readonly deliveryRepo: Repository<WebhookDelivery>,
  ) {
    this.http = axios.create({
      timeout: Number(process.env.WEBHOOK_TIMEOUT_MS ?? 5000),
    });
  }

  private toPublic(sub: WebhookSubscription): PublicSubscription {
    return {
      id: sub.id,
      url: sub.url,
      eventTypes: sub.eventTypes ?? [],
      isActive: sub.isActive,
      lastSuccessAt: sub.lastSuccessAt,
      lastFailureAt: sub.lastFailureAt,
      failureCount: sub.failureCount,
      createdAt: sub.createdAt,
    };
  }

  async create(dto: CreateSubscriptionDto): Promise<PublicSubscription & { secret: string }> {
    const secret = dto.secret ?? crypto.randomBytes(24).toString('base64url');
    const entity = this.subRepo.create({
      url: dto.url,
      secret,
      eventTypes: dto.eventTypes,
    });
    const saved = await this.subRepo.save(entity);
    return { ...this.toPublic(saved), secret };
  }

  async findAll(): Promise<PublicSubscription[]> {
    const rows = await this.subRepo.find({ order: { createdAt: 'DESC' } });
    return rows.map((r) => this.toPublic(r));
  }

  async remove(id: string): Promise<void> {
    const result = await this.subRepo.delete({ id });
    if (!result.affected) throw new NotFoundException(`Webhook ${id} 不存在`);
  }

  /**
   * Enqueue a delivery for every subscription matching the event type.
   * The actual HTTP call is best-effort (see `deliverPending` worker).
   */
  async emit(eventType: WebhookEventType, payload: Record<string, unknown>): Promise<void> {
    const subs = await this.subRepo.find({
      where: { isActive: true },
    });
    const matched = subs.filter((s) => s.eventTypes?.includes(eventType));
    if (matched.length === 0) return;

    const now = new Date();
    await this.deliveryRepo.save(
      matched.map((s) =>
        this.deliveryRepo.create({
          subscriptionId: s.id,
          eventType,
          payload,
          status: 'pending',
          attempts: 0,
          nextAttemptAt: now,
        }),
      ),
    );
  }

  /**
   * Worker: pick up to `batchSize` pending deliveries whose `next_attempt_at`
   * is due and attempt them. Retries up to MAX_ATTEMPTS with exponential backoff.
   */
  async deliverPending(batchSize = 10): Promise<{ attempted: number; delivered: number }> {
    const now = new Date();
    const pending = await this.deliveryRepo.find({
      where: [
        { status: 'pending', nextAttemptAt: LessThanOrEqual(now) },
        { status: 'pending', nextAttemptAt: undefined },
      ],
      take: batchSize,
      order: { createdAt: 'ASC' },
    });

    if (pending.length === 0) return { attempted: 0, delivered: 0 };

    const subs = await this.subRepo.find({
      where: { id: In(pending.map((p) => p.subscriptionId)) },
    });
    const subById = new Map(subs.map((s) => [s.id, s]));

    let delivered = 0;
    for (const delivery of pending) {
      const sub = subById.get(delivery.subscriptionId);
      if (!sub || !sub.isActive) {
        delivery.status = 'failed';
        delivery.errorMessage = 'subscription missing or inactive';
        await this.deliveryRepo.save(delivery);
        continue;
      }
      const result = await this.attemptDelivery(sub, delivery);
      if (result.delivered) delivered++;
    }

    return { attempted: pending.length, delivered };
  }

  private async attemptDelivery(
    sub: WebhookSubscription,
    delivery: WebhookDelivery,
  ): Promise<{ delivered: boolean }> {
    const body = JSON.stringify({
      id: delivery.id,
      eventType: delivery.eventType,
      createdAt: delivery.createdAt,
      payload: delivery.payload,
    });
    const signature = crypto
      .createHmac('sha256', sub.secret)
      .update(body, 'utf8')
      .digest('hex');

    delivery.attempts += 1;

    try {
      const res = await this.http.post(sub.url, body, {
        headers: {
          'Content-Type': 'application/json',
          'X-NeoTMS-Event': delivery.eventType,
          'X-NeoTMS-Delivery': delivery.id,
          'X-NeoTMS-Signature': `sha256=${signature}`,
          'User-Agent': 'NeoTMS-Webhook/1.0',
        },
        validateStatus: () => true,
      });
      delivery.httpStatus = res.status;
      if (res.status >= 200 && res.status < 300) {
        delivery.status = 'delivered';
        delivery.deliveredAt = new Date();
        delivery.errorMessage = null;
        sub.lastSuccessAt = new Date();
        sub.failureCount = 0;
        await this.deliveryRepo.save(delivery);
        await this.subRepo.save(sub);
        return { delivered: true };
      }
      delivery.errorMessage = `HTTP ${res.status}`;
    } catch (err) {
      delivery.httpStatus = null;
      delivery.errorMessage = err instanceof Error ? err.message : String(err);
    }

    // Schedule retry or mark failed.
    if (delivery.attempts >= MAX_ATTEMPTS) {
      delivery.status = 'failed';
      delivery.nextAttemptAt = null;
    } else {
      delivery.status = 'pending';
      const backoff = BACKOFF_SECONDS[Math.min(delivery.attempts, BACKOFF_SECONDS.length - 1)];
      delivery.nextAttemptAt = new Date(Date.now() + backoff * 1000);
    }

    sub.lastFailureAt = new Date();
    sub.failureCount += 1;
    await this.deliveryRepo.save(delivery);
    await this.subRepo.save(sub);
    this.logger.warn(
      `webhook delivery ${delivery.id} to ${sub.url} failed (attempt ${delivery.attempts}): ${delivery.errorMessage}`,
    );
    return { delivered: false };
  }
}
