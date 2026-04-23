import { IsEmail, IsOptional, IsString, Length } from 'class-validator';

export class AddressDto {
  @IsString()
  @Length(1, 128)
  name!: string;

  @IsString()
  @Length(1, 255)
  street1!: string;

  @IsOptional()
  @IsString()
  @Length(0, 255)
  street2?: string;

  @IsString()
  @Length(1, 128)
  city!: string;

  @IsOptional()
  @IsString()
  @Length(0, 64)
  state?: string;

  @IsString()
  @Length(1, 32)
  postalCode!: string;

  @IsString()
  @Length(2, 2)
  country!: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsEmail()
  email?: string;
}
