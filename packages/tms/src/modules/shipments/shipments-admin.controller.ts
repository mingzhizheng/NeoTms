import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { IsString, Length } from 'class-validator';
import { JwtAuthGuard } from '../../common/auth/jwt.guard';
import { AgentDispatcher } from '../agents/agent-dispatcher.service';
import { ShipmentsService } from './shipments.service';
import { TrackingPollerService } from './tracking-poller.service';

class PrintShipmentDto {
  @IsString()
  @Length(36, 36)
  agentId!: string;

  @IsString()
  @Length(1, 64)
  printerAlias!: string;
}

/**
 * Admin-side endpoints on a specific shipment:
 *   GET  /api/shipments/:id/label   — raw label bytes
 *   POST /api/shipments/:id/print   — dispatch to a connected NeoPrint agent
 *
 * These live on a separate mount point from the `/api/tms/*` integrator
 * surface so they can be permissioned/audited differently later.
 */
@Controller('shipments')
@UseGuards(JwtAuthGuard)
export class ShipmentsAdminController {
  constructor(
    private readonly shipments: ShipmentsService,
    private readonly dispatcher: AgentDispatcher,
    private readonly poller: TrackingPollerService,
  ) {}

  /**
   * Manually trigger a tracking-poll run (outside the 30-minute cron tick).
   * Useful during incident recovery or for integration tests. Body is the
   * optional runtime overrides: batchSize, concurrency, minStaleMinutes.
   */
  @Post('poll-tracking')
  async runPoll(@Body() opts: {
    batchSize?: number;
    concurrency?: number;
    minStaleMinutes?: number;
  } = {}) {
    return this.poller.run(opts);
  }

  @Get(':id/label')
  async downloadLabel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Buffer> {
    const label = await this.shipments.getLabel(id);
    const contentType =
      label.format === 'PDF'
        ? 'application/pdf'
        : label.format === 'PNG'
        ? 'image/png'
        : 'application/vnd.zebra.zpl';
    res.setHeader('Content-Type', contentType);
    const filename = `${label.trackingNo ?? id}.${label.format.toLowerCase()}`;
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return label.data;
  }

  @Post(':id/print')
  async printLabel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: PrintShipmentDto,
  ) {
    const label = await this.shipments.getLabel(id);
    if (label.format !== 'ZPL') {
      throw new BadRequestException(
        `NeoPrint only supports ZPL; this shipment's label is ${label.format}`,
      );
    }
    const result = await this.dispatcher.dispatchPrint({
      agentId: dto.agentId,
      printerAlias: dto.printerAlias,
      dataBase64: label.data.toString('base64'),
    });
    return {
      shipmentId: id,
      trackingNo: label.trackingNo ?? null,
      agentId: dto.agentId,
      printerAlias: dto.printerAlias,
      bytesSent: result.bytesSent,
      printedAt: new Date().toISOString(),
    };
  }
}
