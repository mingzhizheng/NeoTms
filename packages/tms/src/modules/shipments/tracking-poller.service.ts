import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThan, Or, Repository } from 'typeorm';
import { AccountsService } from '../accounts/accounts.service';
import { CarrierRegistry } from '../carriers/carrier-registry.service';
import { TrackingEvent } from '../tracking/entities/tracking-event.entity';
import { WebhooksService } from '../webhooks/webhooks.service';
import { Shipment } from './entities/shipment.entity';
import { concurrentMap } from '../../common/util/concurrent-map';

export interface PollRunResult {
  picked: number;
  ok: number;
  errors: number;
  newEvents: number;
}

const POLLABLE_STATUSES = ['created', 'in_transit'] as const;
const TERMINAL_TRACKING_CODES = new Set([
  'delivered',
  'returned',
  'cancelled',
  'voided',
]);

const DEFAULT_BATCH_SIZE = 25;
const DEFAULT_CONCURRENCY = 4;
const POLL_INTERVAL_MIN_MINUTES = 15;

@Injectable()
export class TrackingPollerService {
  private readonly logger = new Logger(TrackingPollerService.name);
  /** Re-entrancy guard so two scheduler ticks can't overlap. */
  private inFlight = false;

  constructor(
    @InjectRepository(Shipment)
    private readonly shipmentRepo: Repository<Shipment>,
    @InjectRepository(TrackingEvent)
    private readonly trackingRepo: Repository<TrackingEvent>,
    private readonly accountsService: AccountsService,
    private readonly carrierRegistry: CarrierRegistry,
    private readonly webhooks: WebhooksService,
  ) {}

  /**
   * Cron tick: every 15 minutes pick a batch of pollable shipments. Disabled
   * when TRACKING_POLLER_DISABLED=true (useful for dev or single-shot tests).
   */
  @Cron(CronExpression.EVERY_30_MINUTES)
  async tick(): Promise<void> {
    if (process.env.TRACKING_POLLER_DISABLED === 'true') return;
    if (this.inFlight) {
      this.logger.warn('tracking poller tick skipped — previous run still in flight');
      return;
    }
    this.inFlight = true;
    try {
      const result = await this.run({});
      this.logger.log(
        `tracking poll picked=${result.picked} ok=${result.ok} errors=${result.errors} newEvents=${result.newEvents}`,
      );
    } finally {
      this.inFlight = false;
    }
  }

  /**
   * Imperative runner used by both the cron and the manual trigger endpoint.
   * Picks shipments whose status is pollable and that haven't been polled in
   * the last `minStaleMinutes` minutes.
   */
  async run(opts: {
    batchSize?: number;
    concurrency?: number;
    minStaleMinutes?: number;
  }): Promise<PollRunResult> {
    const batchSize = opts.batchSize ?? DEFAULT_BATCH_SIZE;
    const concurrency = opts.concurrency ?? DEFAULT_CONCURRENCY;
    const minStaleMinutes = opts.minStaleMinutes ?? POLL_INTERVAL_MIN_MINUTES;
    const cutoff = new Date(Date.now() - minStaleMinutes * 60_000);

    const candidates = await this.shipmentRepo.find({
      where: {
        status: In([...POLLABLE_STATUSES]),
        lastPolledAt: Or(IsNull(), LessThan(cutoff)),
      },
      order: { lastPolledAt: 'ASC' },
      take: batchSize,
    });

    if (candidates.length === 0) {
      return { picked: 0, ok: 0, errors: 0, newEvents: 0 };
    }

    let okCount = 0;
    let errCount = 0;
    let newEventsTotal = 0;

    await concurrentMap(candidates, concurrency, async (shipment) => {
      try {
        const newEvents = await this.pollOne(shipment);
        newEventsTotal += newEvents;
        okCount++;
      } catch (err) {
        errCount++;
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(`poll failed for ${shipment.id} (${shipment.trackingNo}): ${msg}`);
        await this.shipmentRepo
          .update(shipment.id, {
            lastPolledAt: new Date(),
            lastPollStatus: 'error',
            lastPollError: msg.slice(0, 1000),
          })
          .catch(() => undefined);
      }
    });

    return {
      picked: candidates.length,
      ok: okCount,
      errors: errCount,
      newEvents: newEventsTotal,
    };
  }

  /**
   * Poll a single shipment, persist any new events, and emit a webhook
   * `tracking.updated` if the event set changed. Returns the count of
   * newly-saved events for caller statistics.
   */
  private async pollOne(shipment: Shipment): Promise<number> {
    if (!shipment.trackingNo) {
      await this.shipmentRepo.update(shipment.id, {
        lastPolledAt: new Date(),
        lastPollStatus: 'skipped',
        lastPollError: 'no tracking number yet',
      });
      return 0;
    }

    const account = await this.accountsService.findActiveByCarrier(shipment.carrier);
    if (!account) {
      await this.shipmentRepo.update(shipment.id, {
        lastPolledAt: new Date(),
        lastPollStatus: 'skipped',
        lastPollError: `no active account for ${shipment.carrier}`,
      });
      return 0;
    }

    const adapter = this.carrierRegistry.get(shipment.carrier);
    const events = await adapter.track({
      account,
      trackingNo: shipment.trackingNo,
    });

    // Compare against existing events to avoid double-firing webhooks.
    const existing = await this.trackingRepo.find({
      where: { shipmentId: shipment.id },
      select: ['eventCode', 'eventAt'],
    });
    const existingKeys = new Set(
      existing.map((e) => `${e.eventCode}|${e.eventAt.toISOString()}`),
    );
    const fresh = events.filter(
      (e) => !existingKeys.has(`${e.eventCode}|${e.eventAt.toISOString()}`),
    );

    if (fresh.length > 0) {
      await this.trackingRepo.save(
        fresh.map((e) =>
          this.trackingRepo.create({
            shipmentId: shipment.id,
            eventCode: e.eventCode,
            description: e.description,
            location: e.location ?? null,
            eventAt: e.eventAt,
            rawPayload: e.raw ?? null,
          }),
        ),
      );

      // If the latest event signals a terminal state, update shipment status
      // so subsequent polls skip it.
      const latest = [...fresh, ...events].sort(
        (a, b) => b.eventAt.getTime() - a.eventAt.getTime(),
      )[0];
      const lower = (latest?.eventCode ?? '').toLowerCase();
      let newStatus: string | undefined;
      if (TERMINAL_TRACKING_CODES.has(lower)) newStatus = 'delivered';
      else newStatus = 'in_transit';

      await this.shipmentRepo.update(shipment.id, {
        status: newStatus as Shipment['status'],
        lastPolledAt: new Date(),
        lastPollStatus: 'ok',
        lastPollError: null,
      });

      // Fire-and-forget webhook with the freshly-discovered events only.
      this.webhooks
        .emit('tracking.updated', {
          shipmentId: shipment.id,
          trackingNo: shipment.trackingNo,
          carrier: shipment.carrier,
          events: fresh.map((e) => ({
            eventCode: e.eventCode,
            description: e.description,
            location: e.location,
            eventAt: e.eventAt,
          })),
        })
        .catch((err) =>
          this.logger.warn(
            `poller webhook emit failed for ${shipment.id}: ${err?.message ?? err}`,
          ),
        );
    } else {
      await this.shipmentRepo.update(shipment.id, {
        lastPolledAt: new Date(),
        lastPollStatus: 'ok',
        lastPollError: null,
      });
    }

    return fresh.length;
  }
}
