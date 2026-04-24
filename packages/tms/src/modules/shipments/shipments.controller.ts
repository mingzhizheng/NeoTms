import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt.guard';
import {
  BATCH_DEFAULT_CONCURRENCY,
  BatchShipBodyDto,
} from './dto/batch-ship.dto';
import { CreateShipmentBodyDto } from './dto/create-shipment.dto';
import { RateShopDto } from './dto/rate-shop.dto';
import { RatesDto } from './dto/rates.dto';
import { ValidateAddressDto } from './dto/validate-address.dto';
import { ShipmentsService } from './shipments.service';

@Controller('tms')
@UseGuards(JwtAuthGuard)
export class ShipmentsController {
  constructor(private readonly service: ShipmentsService) {}

  @Post('rate-shop')
  rateShop(@Body() dto: RateShopDto) {
    return this.service.rateShop(dto);
  }

  @Post('rates')
  rates(@Body() dto: RatesDto) {
    return this.service.ratesMulti(dto);
  }

  @Post('create-shipment')
  createShipment(@Body() dto: CreateShipmentBodyDto) {
    return this.service.createShipment(dto);
  }

  @Post('batch-ship')
  batchShip(@Body() dto: BatchShipBodyDto) {
    return this.service.batchShip(
      dto.shipments,
      dto.concurrency ?? BATCH_DEFAULT_CONCURRENCY,
    );
  }

  @Post('validate-address')
  validateAddress(@Body() dto: ValidateAddressDto) {
    return this.service.validateAddress(dto);
  }

  @Get('track/:trackingNo')
  track(@Param('trackingNo') trackingNo: string) {
    return this.service.track(trackingNo);
  }

  @Post('void/:trackingNo')
  voidShipment(@Param('trackingNo') trackingNo: string) {
    return this.service.voidShipment(trackingNo);
  }
}
