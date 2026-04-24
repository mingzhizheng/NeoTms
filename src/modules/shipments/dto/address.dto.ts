import { IsEmail, IsOptional, IsString, Length } from 'class-validator';

export class AddressDto {
  @IsString()
  @Length(1, 128)
  name!: string;

  /** USPS Labels v3 prefers split firstName/lastName; FedEx/UPS use `name`. */
  @IsOptional()
  @IsString()
  @Length(0, 64)
  firstName?: string;

  @IsOptional()
  @IsString()
  @Length(0, 64)
  lastName?: string;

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
