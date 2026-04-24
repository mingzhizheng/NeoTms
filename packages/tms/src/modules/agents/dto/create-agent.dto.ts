import { IsObject, IsOptional, IsString, Length } from 'class-validator';

export class CreateAgentDto {
  @IsString()
  @Length(1, 64)
  warehouseId!: string;

  @IsString()
  @Length(1, 128)
  name!: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class UpdateAgentDto {
  @IsOptional()
  @IsString()
  @Length(1, 128)
  name?: string;

  @IsOptional()
  @IsString()
  @Length(1, 64)
  warehouseId?: string;

  @IsOptional()
  isActive?: boolean;

  @IsOptional()
  metadata?: Record<string, unknown> | null;
}
