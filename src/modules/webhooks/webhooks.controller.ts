import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt.guard';
import { CreateWebhookSubscriptionDto } from './dto/create-subscription.dto';
import { WebhooksService } from './webhooks.service';

@Controller('webhooks')
@UseGuards(JwtAuthGuard)
export class WebhooksController {
  constructor(private readonly service: WebhooksService) {}

  @Post()
  create(@Body() dto: CreateWebhookSubscriptionDto) {
    return this.service.create(dto);
  }

  @Get()
  findAll() {
    return this.service.findAll();
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', new ParseUUIDPipe()) id: string): Promise<void> {
    await this.service.remove(id);
  }

  /**
   * Manual delivery worker trigger — production deployments should wrap
   * `service.deliverPending()` in a cron (every 30-60s) or a queue consumer.
   * Exposing it as an endpoint lets ops kick it after an outage without
   * waiting for the cron tick.
   */
  @Post('deliver-pending')
  deliverPending() {
    return this.service.deliverPending();
  }
}
