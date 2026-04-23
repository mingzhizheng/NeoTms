import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt.guard';
import { CreateShipmentBodyDto } from './dto/create-shipment.dto';
import { RateShopDto } from './dto/rate-shop.dto';
import { RatesDto } from './dto/rates.dto';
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

  @Get('track/:trackingNo')
  track(@Param('trackingNo') trackingNo: string) {
    return this.service.track(trackingNo);
  }

  @Post('void/:trackingNo')
  voidShipment(@Param('trackingNo') trackingNo: string) {
    return this.service.voidShipment(trackingNo);
  }
}
