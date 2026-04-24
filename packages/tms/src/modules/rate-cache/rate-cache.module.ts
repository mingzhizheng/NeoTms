import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RateCache } from './entities/rate-cache.entity';
import { RateCacheService } from './rate-cache.service';

@Module({
  imports: [TypeOrmModule.forFeature([RateCache])],
  providers: [RateCacheService],
  exports: [RateCacheService],
})
export class RateCacheModule {}
