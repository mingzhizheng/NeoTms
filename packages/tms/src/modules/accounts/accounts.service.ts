import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CredentialCipher } from '../../common/crypto/credential-cipher';
import { CarrierAccount, CarrierCode } from './entities/carrier-account.entity';
import { CreateAccountDto, UpdateAccountDto } from './dto/create-account.dto';

export interface PublicCarrierAccount {
  id: string;
  carrier: CarrierCode;
  displayName: string;
  accountNo: string | null;
  providerType: string;
  isActive: boolean;
  hasApiKey: boolean;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class AccountsService {
  constructor(
    @InjectRepository(CarrierAccount)
    private readonly repo: Repository<CarrierAccount>,
    private readonly cipher: CredentialCipher,
  ) {}

  private toPublic(account: CarrierAccount): PublicCarrierAccount {
    return {
      id: account.id,
      carrier: account.carrier,
      displayName: account.displayName,
      accountNo: account.accountNo,
      providerType: account.providerType,
      isActive: account.isActive,
      hasApiKey: Boolean(account.apiKeyEncrypted),
      metadata: account.metadata,
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
    };
  }

  async create(dto: CreateAccountDto): Promise<PublicCarrierAccount> {
    const entity = this.repo.create({
      carrier: dto.carrier,
      displayName: dto.displayName,
      accountNo: dto.accountNo ?? null,
      apiKeyEncrypted: dto.apiKey ? this.cipher.encrypt(dto.apiKey) : null,
      providerType: dto.providerType ?? 'direct',
      isActive: dto.isActive ?? true,
      metadata: dto.metadata ?? null,
    });
    const saved = await this.repo.save(entity);
    return this.toPublic(saved);
  }

  async findAll(): Promise<PublicCarrierAccount[]> {
    const items = await this.repo.find({ order: { createdAt: 'DESC' } });
    return items.map((a) => this.toPublic(a));
  }

  async findOne(id: string): Promise<PublicCarrierAccount> {
    const found = await this.repo.findOne({ where: { id } });
    if (!found) throw new NotFoundException(`承运商账号 ${id} 不存在`);
    return this.toPublic(found);
  }

  async update(id: string, dto: UpdateAccountDto): Promise<PublicCarrierAccount> {
    const found = await this.repo.findOne({ where: { id } });
    if (!found) throw new NotFoundException(`承运商账号 ${id} 不存在`);

    if (dto.displayName !== undefined) found.displayName = dto.displayName;
    if (dto.accountNo !== undefined) found.accountNo = dto.accountNo;
    if (dto.apiKey !== undefined) {
      found.apiKeyEncrypted = dto.apiKey ? this.cipher.encrypt(dto.apiKey) : null;
    }
    if (dto.isActive !== undefined) found.isActive = dto.isActive;
    if (dto.metadata !== undefined) found.metadata = dto.metadata;

    const saved = await this.repo.save(found);
    return this.toPublic(saved);
  }

  async remove(id: string): Promise<void> {
    const result = await this.repo.delete({ id });
    if (!result.affected) throw new NotFoundException(`承运商账号 ${id} 不存在`);
  }

  async findActiveByCarrier(carrier: CarrierCode): Promise<CarrierAccount | null> {
    return this.repo.findOne({
      where: { carrier, isActive: true },
      order: { createdAt: 'ASC' },
    });
  }

  async findAllActiveByCarrier(carrier: CarrierCode): Promise<CarrierAccount[]> {
    return this.repo.find({
      where: { carrier, isActive: true },
      order: { createdAt: 'ASC' },
    });
  }

  async findEntityById(id: string): Promise<CarrierAccount | null> {
    return this.repo.findOne({ where: { id } });
  }

  decryptApiKey(account: CarrierAccount): string | null {
    if (!account.apiKeyEncrypted) return null;
    return this.cipher.decrypt(account.apiKeyEncrypted);
  }

  /**
   * Decrypt credentials_encrypted as a typed JSON object.
   * Used by FedEx/UPS adapters whose credentials are `{clientId, clientSecret, ...}`.
   * Returns null when the account has no credentials stored.
   * Throws ServiceUnavailableException on malformed JSON so downstream error
   * mapping surfaces an AUTH-class failure instead of UNKNOWN.
   */
  decryptCredentials<T>(account: CarrierAccount): T | null {
    const raw = this.decryptApiKey(account);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch (err) {
      throw new ServiceUnavailableException(
        `承运商账号 ${account.id} 凭据解析失败（非合法 JSON）: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
