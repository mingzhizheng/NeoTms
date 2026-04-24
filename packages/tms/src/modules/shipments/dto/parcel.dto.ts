import { IsNumber, IsPositive, Max } from 'class-validator';

export class ParcelDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(150)
  weightLb!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(108)
  lengthIn!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(108)
  widthIn!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(108)
  heightIn!: number;
}
