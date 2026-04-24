import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as crypto from 'crypto';
import { Repository } from 'typeorm';
import { ApiKey } from './entities/api-key.entity';

export interface PublicApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  isActive: boolean;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
}

export interface CreatedApiKey extends PublicApiKey {
  /** Raw key, shown only once at creation time. */
  key: string;
}

export interface CreateApiKeyDto {
  name: string;
  scopes?: string[];
  expiresAt?: Date | null;
}

export interface UpdateApiKeyDto {
  name?: string;
  scopes?: string[];
  isActive?: boolean;
  expiresAt?: Date | null;
}

@Injectable()
export class ApiKeysService {
  constructor(
    @InjectRepository(ApiKey)
    private readonly repo: Repository<ApiKey>,
  ) {}

  private static hash(raw: string): string {
    return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
  }

  /**
   * Generate a raw key with a human-recognisable prefix so admins can identify
   * it in listings without ever seeing the secret again.
   */
  private static generateRawKey(): string {
    // 32 bytes => 43 chars urlsafe; prefix `ntms_` identifies the product.
    const bytes = crypto.randomBytes(32).toString('base64url');
    return `ntms_${bytes}`;
  }

  private toPublic(entity: ApiKey): PublicApiKey {
    return {
      id: entity.id,
      name: entity.name,
      keyPrefix: entity.keyPrefix,
      scopes: entity.scopes ?? [],
      isActive: entity.isActive,
      lastUsedAt: entity.lastUsedAt,
      expiresAt: entity.expiresAt,
      createdAt: entity.createdAt,
    };
  }

  async create(dto: CreateApiKeyDto): Promise<CreatedApiKey> {
    const raw = ApiKeysService.generateRawKey();
    const entity = this.repo.create({
      name: dto.name,
      keyPrefix: raw.slice(0, 12),
      keyHash: ApiKeysService.hash(raw),
      scopes: dto.scopes ?? [],
      expiresAt: dto.expiresAt ?? null,
    });
    const saved = await this.repo.save(entity);
    return { ...this.toPublic(saved), key: raw };
  }

  async findAll(): Promise<PublicApiKey[]> {
    const rows = await this.repo.find({ order: { createdAt: 'DESC' } });
    return rows.map((r) => this.toPublic(r));
  }

  async update(id: string, dto: UpdateApiKeyDto): Promise<PublicApiKey> {
    const row = await this.repo.findOne({ where: { id } });
    if (!row) throw new NotFoundException(`API key ${id} 不存在`);
    if (dto.name !== undefined) row.name = dto.name;
    if (dto.scopes !== undefined) row.scopes = dto.scopes;
    if (dto.isActive !== undefined) row.isActive = dto.isActive;
    if (dto.expiresAt !== undefined) row.expiresAt = dto.expiresAt;
    const saved = await this.repo.save(row);
    return this.toPublic(saved);
  }

  async revoke(id: string): Promise<void> {
    const result = await this.repo.delete({ id });
    if (!result.affected) throw new NotFoundException(`API key ${id} 不存在`);
  }

  /**
   * Verify a raw key presented in `X-Api-Key` header.
   * Returns the ApiKey entity when valid & active & unexpired, null otherwise.
   * Also best-effort updates `last_used_at`.
   */
  async verify(raw: string): Promise<ApiKey | null> {
    if (!raw || !raw.startsWith('ntms_')) return null;
    const hash = ApiKeysService.hash(raw);
    const row = await this.repo.findOne({ where: { keyHash: hash } });
    if (!row) return null;
    if (!row.isActive) return null;
    if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return null;

    // Fire-and-forget update — a race on last_used_at is harmless.
    this.repo
      .update(row.id, { lastUsedAt: new Date() })
      .catch(() => undefined);
    return row;
  }
}
